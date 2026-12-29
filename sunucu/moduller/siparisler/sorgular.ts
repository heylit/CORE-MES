import type { Db } from '#cekirdek/db.ts';
import { adSirasi, adSirasiBirlesimi, durumSirasi, siralamaSql } from '#cekirdek/liste.ts';
import type { Dilim, SiralamaIstegi, SiralamaSutunu, SiralamaTanimi } from '#cekirdek/liste.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { KayitIziHam } from '../kisiler/disari.ts';
import { SIPARIS_DURUMLARI, TEKLIF_DURUMLARI } from '#paylasilan/sozlesme/siparisler.ts';
import { LOGO_BEKLEYEN_HALLERI, type LogoBekleyenHali } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import type { FormTuru, KarsilamaYolu, SiparisDurumu, SiparisListesiSuzgeci, TeklifArsivNedeni, TeklifDurumu, TeklifFormuMetni, TeklifListesiSuzgeci, TerminYerlesimi } from '#paylasilan/sozlesme/siparisler.ts';
import { RFQ_DURUMLARI } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import type { BaslikDurumu, NoGoNedeni, RfqDurumu, RfqListesiSuzgeci } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import type { OnayNedenleri } from './teklif-onay-kurallari.ts';
import type { RfqFormTuru } from '#paylasilan/sozlesme/siparisler-rfq-formu.ts';
import type { EmirTuru } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { MALZEME_KARTI_IZ_YOLU, malzemeKartiIzParametreleri, type MalzemeKartiAnahtari, type MalzemeKartiIzi } from '#paylasilan/malzeme-karti-izi.ts';

export interface SiparisSatiri {
  id: number;
  no: string;
  durum: SiparisDurumu;
  firma_id: number;
  firma_kodu: string | null;
  musteri_siparis_no: string | null;
  siparis_tarihi: string;
  termin: string | null;
  para_birimi: string;
  kdv_orani: string;
  odeme_kosulu: string | null;
  aciklama: string | null;
  ara_toplam: string | null;
  kdv_tutari: string | null;
  genel_toplam: string | null;
  gecikme_ceza_orani: string | null;
  ceza_tavani_orani: string | null;
  odeme_vadesi_gun: number | null;
  iptal_nedeni: string | null;
  olusturma: string;
  guncelleme: string | null;
  onay_zamani: string | null;
  olusturan_id: number;
  guncelleyen_id: number | null;
  onaylayan_id: number | null;
  surum: number;
  arsiv_an: string | null;
  arsivleyen_id: number | null;
  // 3455-3: SECIM okur; başka seçimde yoksa işaretsiz sayılır.
  toplu?: boolean;
  logo_baglanacak?: boolean;
  // 4612 a: SECIM okur.
  proje_id?: number | null;
}

// Satır tutarı iki ondalığa yuvarlanır; toplam yuvarlanmış satırların toplamıdır, KDV toplamdan hesaplanır.
const GENEL_TOPLAM = 't.ara_toplam + round(t.ara_toplam * s.kdv_orani / 100, 2)';
const ARA_TOPLAM = `CROSS JOIN LATERAL (
    SELECT CASE WHEN bool_and(r.birim_fiyat IS NOT NULL) IS FALSE THEN NULL
           ELSE coalesce(sum(round(r.miktar * r.birim_fiyat, 2)), 0) END::numeric(20,2) AS ara_toplam
      FROM siparisler_siparis_satiri r WHERE r.siparis_id = s.id
  ) t`;
const SECIM = `SELECT s.id, s.no, s.durum, s.firma_id, s.firma_kodu, s.musteri_siparis_no, s.siparis_tarihi, s.termin, s.para_birimi, s.kdv_orani,
                      s.odeme_kosulu, s.aciklama, t.ara_toplam, round(t.ara_toplam * s.kdv_orani / 100, 2) AS kdv_tutari,
                      ${GENEL_TOPLAM} AS genel_toplam, s.gecikme_ceza_orani,
                      s.ceza_tavani_orani, s.odeme_vadesi_gun, s.iptal_nedeni,
                      ${zamanMetni('s.olusturma')} AS olusturma, ${zamanMetni('s.guncelleme')} AS guncelleme,
                      ${zamanMetni('s.onay_zamani')} AS onay_zamani, s.surum, ${zamanMetni('s.arsiv_an')} AS arsiv_an, s.arsivleyen_id, s.olusturan_id, s.guncelleyen_id, s.onaylayan_id,
                      s.toplu_yukleme_id IS NOT NULL AS toplu, s.logo_baglanacak, s.proje_id
                 FROM siparisler_siparis s
                 ${ARA_TOPLAM}`;

// 5050: kaydı Logo'dan alma işlemi açtıysa kayıt ile sırası aynı işlemde, aynı anla yazılır. CORE'da açılıp sonradan elle Logo kaydına bağlanan
// sipariş de logodan_alindi taşır ama sırası sonra yazılmıştır; gönderilen kayıt bu işareti hiç taşımaz.
export type LogodanTuru = 'siparis' | 'teklif';
const LOGODAN = (tur: LogodanTuru, kayit: string): string =>
  `EXISTS (SELECT 1 FROM siparisler_logo_gonderim g WHERE g.tur = '${tur}' AND g.${tur}_id = ${kayit}.id AND g.logodan_alindi${tur === 'siparis' ? ` AND g.olusturma = ${kayit}.olusturma` : ''})`;
export type SiparisSiralamasi = NonNullable<SiparisListesiSuzgeci['sirala']>;
export const SIRALAMA: SiralamaTanimi<SiparisSiralamasi> = {
  // 4763: terminsiz sipariş iki yönde de sondadır.
  sutunlar: {
    no: { sql: 's.no', tur: 'metin' }, firma: adSirasi('firma_sirasi'), firmaKodu: { sql: 's.firma_kodu', tur: 'metin', bosOlabilir: true },
    siparisTarihi: 's.siparis_tarihi', termin: { sql: 's.termin', tur: 'zaman', bosOlabilir: true }, durum: durumSirasi('s.durum', SIPARIS_DURUMLARI),
    tutar: { sql: GENEL_TOPLAM, tur: 'sayi', bosOlabilir: true, birim: 's.para_birimi', islem: 'siparisler.fiyat-oku' },
    kaynak: { sql: `(${LOGODAN('siparis', 's')})::int`, tur: 'sayi' }, musteriSiparisNo: { sql: 's.musteri_siparis_no', tur: 'metin', bosOlabilir: true },
    proje: adSirasi('proje_sirasi'), odemeKosulu: { sql: 's.odeme_kosulu', tur: 'metin', bosOlabilir: true }, aciklama: { sql: 's.aciklama', tur: 'metin', bosOlabilir: true },
    kayitIzi: { sql: 'coalesce(s.guncelleme, s.olusturma)', tur: 'zaman' }, onaylayan: adSirasi('kisi_sirasi'),
  },
  ikincil: 's.id',
  varsayilan: { sutun: 's.siparis_tarihi', yon: 'azalan' },
};

export interface SiparisSuzgeci {
  // Aramaya uyan siparişler (liste-arama.ts); null süzmez.
  eslesen: readonly number[] | null;
  durum: SiparisDurumu | null;
  firmaId: number | null;
  // Deneme işaretli sipariş listede sayılmaz ve görünmez (3395 madde 2).
  gizli: readonly number[];
  // 3425 a: null süzmez; true yalnız arşivdekiler, false arşivdekiler hariç.
  arsiv: boolean | null;
  // 3854: null süzmez; verilirse yalnız bu kartı kaleminde taşıyanlar.
  malzemeNo: number | null;
  // 4827: null süzmez; verilirse yalnız bu siparişler.
  yalniz: readonly number[] | null;
}

const KOSUL = `WHERE ($1::int[] IS NULL OR s.id = ANY($1::int[]))
                 AND ($2::text IS NULL OR s.durum = $2) AND ($3::int IS NULL OR s.firma_id = $3) AND NOT (s.id = ANY($4::int[]))
                 AND ($5::boolean IS NULL OR (s.arsiv_an IS NOT NULL) = $5)
                 AND ($6::int IS NULL OR EXISTS (SELECT 1 FROM siparisler_siparis_satiri k WHERE k.siparis_id = s.id AND k.malzeme_no = $6))
                 AND ($7::int[] IS NULL OR s.id = ANY($7::int[]))`;
const kosulParametreleri = (s: SiparisSuzgeci): unknown[] => [s.eslesen === null ? null : [...s.eslesen], s.durum, s.firmaId, [...s.gizli], s.arsiv, s.malzemeNo, s.yalniz === null ? null : [...s.yalniz]];

// 5045: liste araması. Adaylar, listede geçen firma, proje ve malzeme kimlikleridir (adları sahiplerinden okunur); sonra adı uyan
// kimlikler ile bu modülün kendi alanları (numaralar, konu, tanım) birlikte aranır. Teklifte yalnız geçerli kalemler aranır.
export type AramaTuru = 'siparis' | 'teklif';
export async function aramaAdaylari(db: Db, tur: AramaTuru): Promise<{ firmalar: number[]; projeler: number[]; malzemeler: number[] }> {
  const [baslik, satir] = tur === 'siparis' ? ['siparisler_siparis', 'siparisler_siparis_satiri'] : ['siparisler_teklif', 'siparisler_teklif_satiri'];
  return await db.tek<{ firmalar: number[]; projeler: number[]; malzemeler: number[] }>(
    `SELECT ARRAY(SELECT DISTINCT firma_id FROM ${baslik}) AS firmalar,
            ARRAY(SELECT proje_id FROM ${baslik} WHERE proje_id IS NOT NULL UNION SELECT proje_id FROM ${satir} WHERE proje_id IS NOT NULL) AS projeler,
            ARRAY(SELECT DISTINCT malzeme_no FROM ${satir} WHERE malzeme_no IS NOT NULL) AS malzemeler`) ?? { firmalar: [], projeler: [], malzemeler: [] };
}
export interface AramaEslesmesi { desen: string; firmalar: readonly number[]; projeler: readonly number[]; malzemeler: readonly number[] }
export async function aramayaUyanlar(db: Db, tur: AramaTuru, e: AramaEslesmesi): Promise<number[]> {
  // Aranan metin gibi (aramaMetni) sütunun da art arda boşluğu teke iner: Logo'dan gelen tanımda çift boşluk olur.
  const uyar = (...alanlar: string[]): string => alanlar.map((a) => `public.arama_sade(regexp_replace(${a}, '\\s+', ' ', 'g')) LIKE $1`).join(' OR ');
  const sql = tur === 'siparis'
    ? `SELECT s.id FROM siparisler_siparis s
        WHERE ${uyar('s.no', 's.musteri_siparis_no')} OR s.firma_id = ANY($2::int[]) OR s.proje_id = ANY($3::int[])
           OR EXISTS (SELECT 1 FROM siparisler_siparis_satiri k WHERE k.siparis_id = s.id AND (k.proje_id = ANY($3::int[]) OR k.malzeme_no = ANY($4::int[])))`
    : `SELECT t.id FROM siparisler_teklif t LEFT JOIN siparisler_rfq r ON r.id = t.rfq_id LEFT JOIN siparisler_siparis s ON s.id = t.siparis_id
        WHERE ${uyar('t.no', 't.baslik', 'r.no', 'r.musteri_rfq_no', 's.no', 's.musteri_siparis_no')}
           OR t.firma_id = ANY($2::int[]) OR t.proje_id = ANY($3::int[])
           OR EXISTS (SELECT 1 FROM siparisler_teklif_satiri k WHERE k.teklif_id = t.id AND k.kalem_kumesi = ${gecerliKume('t')}
                       AND (k.proje_id = ANY($3::int[]) OR k.malzeme_no = ANY($4::int[]) OR ${uyar('k.tanim')}))`;
  return (await db.sorgu<{ id: number }>(sql, [e.desen, [...e.firmalar], [...e.projeler], [...e.malzemeler]])).map((r) => r.id);
}

export async function siparisSay(db: Db, s: SiparisSuzgeci): Promise<number> {
  const satir = await db.tek<{ toplam: number }>(`SELECT count(*)::int AS toplam FROM siparisler_siparis s ${KOSUL}`, kosulParametreleri(s));
  return satir?.toplam ?? 0;
}

// 4763 S2: gerçek siparişler ile henüz sipariş olmamış Logo belgeleri tek sıralama ve sayfada. Anahtar siparişte kimlik, Logo belgesinde
// eksi Logo kayıt numarasıdır. Belgeler çağırandan süzülmüş gelir; termini yoktur, termin sıralamasında iki yönde de sondadır.
export interface BirlesikKaynak {
  suzgec: SiparisSuzgeci;
  // null: bütün siparişler; dizi: yalnız Logo satırı eksik olanlar, Logo'dan alınıp fiyatı girilmemiş taslaklar ve açık terminsiz siparişler.
  eksikliler: readonly number[] | null;
  siparislerDahil: boolean;
  // null süzmez; true yalnız Logo'dan alınanlar, false CORE'da açılanlar.
  logodan: boolean | null;
  belgeler: readonly {
    logoKayitNo: number; no: string; tarih: string; termin: string | null; hal: LogoBekleyenHali; tutar: string | null; paraBirimi: string | null;
    // CORE'da firması olmayan belge Logo'daki cari adıyla dizilir (ekranda da o yazar).
    firmaId: number | null; firma: string | null; musteriSiparisNo: string | null;
  }[];
}
// Logo'dan alınmış taslağın fiyatı okunamayan kalemi.
const LOGODAN_FIYATSIZ = `s.durum = 'taslak' AND EXISTS (SELECT 1 FROM siparisler_logo_gonderim g WHERE g.tur = 'siparis' AND g.siparis_id = s.id AND g.logodan_alindi)
  AND EXISTS (SELECT 1 FROM siparisler_siparis_satiri f WHERE f.siparis_id = s.id AND f.birim_fiyat IS NULL)`;
const BIRLESIK = `WITH b AS (
  SELECT s.id::bigint AS anahtar, s.no, s.siparis_tarihi, s.termin, s.durum, s.firma_id, NULL::text AS firma, s.firma_kodu, NULL::numeric AS tutar, s.para_birimi,
         ${LOGODAN('siparis', 's')} AS logodan, s.musteri_siparis_no, s.proje_id, s.odeme_kosulu, s.aciklama,
         coalesce(s.guncelleme, s.olusturma) AS son_iz, s.onaylayan_id
    FROM siparisler_siparis s ${KOSUL}
     AND $8::boolean AND ($9::int[] IS NULL OR s.id = ANY($9::int[]) OR (${LOGODAN_FIYATSIZ}) OR (s.termin IS NULL AND s.durum IN ('taslak', 'onayli')))
     AND ($11::boolean IS NULL OR ${LOGODAN('siparis', 's')} = $11)
  UNION ALL
  SELECT -x."logoKayitNo", x.no, x.tarih, x.termin, x.hal, x."firmaId", x.firma, NULL, x.tutar, x."paraBirimi",
         true, x."musteriSiparisNo", NULL, NULL, NULL,
         NULL, NULL
    FROM jsonb_to_recordset($10::jsonb) AS x("logoKayitNo" bigint, no text, tarih date, termin date, hal text, "firmaId" int, firma text, tutar numeric, "paraBirimi" text, "musteriSiparisNo" text)
)`;
const BIRLESIK_SIRALAMA: SiralamaTanimi<SiparisSiralamasi> = {
  sutunlar: {
    no: { sql: 'b.no', tur: 'metin' }, firma: { sql: 'coalesce(f.ad, b.firma)', tur: 'metin', bosOlabilir: true }, firmaKodu: { sql: 'b.firma_kodu', tur: 'metin', bosOlabilir: true },
    siparisTarihi: 'b.siparis_tarihi', termin: { sql: 'b.termin', tur: 'zaman', bosOlabilir: true },
    // Henüz sipariş olmamış belge taslaktan öncedir; Logo'da iptal edilen, iptal siparişlerle yan yanadır.
    durum: durumSirasi('b.durum', [...LOGO_BEKLEYEN_HALLERI.filter((h) => h !== 'iptal'), ...SIPARIS_DURUMLARI]),
    // Sipariş toplamı yalnız tutara göre dizilirken hesaplanır.
    tutar: {
      sql: `coalesce(b.tutar, (SELECT ${GENEL_TOPLAM} FROM siparisler_siparis s ${ARA_TOPLAM} WHERE s.id = b.anahtar))`,
      tur: 'sayi', bosOlabilir: true, birim: 'b.para_birimi', islem: 'siparisler.fiyat-oku',
    },
    kaynak: { sql: 'b.logodan::int', tur: 'sayi' }, musteriSiparisNo: { sql: 'b.musteri_siparis_no', tur: 'metin', bosOlabilir: true }, proje: adSirasi('proje_sirasi'),
    odemeKosulu: { sql: 'b.odeme_kosulu', tur: 'metin', bosOlabilir: true }, aciklama: { sql: 'b.aciklama', tur: 'metin', bosOlabilir: true },
    kayitIzi: { sql: 'b.son_iz', tur: 'zaman', bosOlabilir: true }, onaylayan: adSirasi('kisi_sirasi'),
  },
  ikincil: 'b.anahtar',
  varsayilan: { sutun: 'b.siparis_tarihi', yon: 'azalan' },
};
const birlesikParametreleri = (k: BirlesikKaynak): unknown[] =>
  [...kosulParametreleri(k.suzgec), k.siparislerDahil, k.eksikliler === null ? null : [...k.eksikliler], JSON.stringify(k.belgeler), k.logodan];
export async function birlesikSay(db: Db, k: BirlesikKaynak): Promise<number> {
  return (await db.tek<{ n: number }>(`${BIRLESIK} SELECT count(*)::int AS n FROM b`, birlesikParametreleri(k)))?.n ?? 0;
}
// `firmalar` (kimlik -> ad) yalnız firmaya, `projeSirasi` yalnız projeye, `kisiSirasi` yalnız onaylayana göre sıralanırken doludur.
export interface BirlesikSiralamaBaglami { firmalar: ReadonlyMap<number, string>; projeSirasi: readonly number[]; kisiSirasi: readonly number[]; kullanici: Kullanici }
export async function birlesikAnahtarlar(db: Db, k: BirlesikKaynak, siralama: SiralamaIstegi<SiparisSiralamasi>, s: BirlesikSiralamaBaglami, dilim: Dilim): Promise<number[]> {
  return (await db.sorgu<{ anahtar: number }>(
    `${BIRLESIK} SELECT b.anahtar::float8 AS anahtar FROM b LEFT JOIN unnest($14::int[], $15::text[]) AS f(id, ad) ON f.id = b.firma_id ${adSirasiBirlesimi('proje_sirasi', 16, 'b.proje_id')} ${adSirasiBirlesimi('kisi_sirasi', 17, 'b.onaylayan_id')}
      ORDER BY ${siralamaSql(BIRLESIK_SIRALAMA, siralama, s.kullanici)} LIMIT $12 OFFSET $13`,
    [...birlesikParametreleri(k), dilim.sinir, dilim.atla, [...s.firmalar.keys()], [...s.firmalar.values()], [...s.projeSirasi], [...s.kisiSirasi]],
  )).map((r) => r.anahtar);
}
export function siparislerKimlikle(db: Db, idler: readonly number[]): Promise<SiparisSatiri[]> {
  return idler.length === 0 ? Promise.resolve([]) : db.sorgu<SiparisSatiri>(`${SECIM} WHERE s.id = ANY($1::int[])`, [idler]);
}
// Projenin siparişten gelen malzemeleri: kalem kendi projesini taşıyabilir (`proje_id`), taşımıyorsa siparişin projesindedir.
export function kalemMalzemeleri(db: Db, siparisIdler: readonly number[], projeIdler: readonly number[]): Promise<{ siparisId: number; projeId: number | null; malzemeNo: number }[]> {
  return db.sorgu<{ siparisId: number; projeId: number | null; malzemeNo: number }>(
    `SELECT DISTINCT k.siparis_id AS "siparisId", k.proje_id AS "projeId", k.malzeme_no AS "malzemeNo"
       FROM siparisler_siparis_satiri k JOIN siparisler_siparis s ON s.id = k.siparis_id
      WHERE s.durum <> 'iptal' AND (k.siparis_id = ANY($1::int[]) OR k.proje_id = ANY($2::int[]))
      ORDER BY 1, 3`, [siparisIdler, projeIdler]);
}
export async function logodanAlinanlar(db: Db, idler: readonly number[]): Promise<Set<number>> {
  if (idler.length === 0) return new Set();
  return new Set((await db.sorgu<{ id: number }>(
    "SELECT DISTINCT siparis_id AS id FROM siparisler_logo_gonderim WHERE tur = 'siparis' AND logodan_alindi AND siparis_id = ANY($1::int[])", [idler])).map((r) => r.id));
}
export async function logodanAcilanlar(db: Db, tur: LogodanTuru, idler: readonly number[]): Promise<Set<number>> {
  if (idler.length === 0) return new Set();
  return new Set((await db.sorgu<{ id: number }>(`SELECT k.id FROM siparisler_${tur} k WHERE k.id = ANY($1::int[]) AND ${LOGODAN(tur, 'k')}`, [idler])).map((r) => r.id));
}

// `firmaSirasi` yalnız firmaya, `projeSirasi` yalnız projeye, `kisiSirasi` yalnız onaylayana göre sıralanırken doludur (ada göre kimlikler; adları sahibi modül verir).
export interface SiralamaBaglami { firmaSirasi: readonly number[]; projeSirasi?: readonly number[]; kisiSirasi?: readonly number[]; kullanici?: Kullanici | undefined }

export function siparisSatirlari(db: Db, s: SiparisSuzgeci, siralama: SiralamaIstegi<SiparisSiralamasi>, b: SiralamaBaglami, dilim: Dilim): Promise<SiparisSatiri[]> {
  return db.sorgu<SiparisSatiri>(
    `${SECIM} ${adSirasiBirlesimi('firma_sirasi', 10, 's.firma_id')} ${adSirasiBirlesimi('proje_sirasi', 11, 's.proje_id')} ${adSirasiBirlesimi('kisi_sirasi', 12, 's.onaylayan_id')} ${KOSUL} ORDER BY ${siralamaSql(SIRALAMA, siralama, b.kullanici)} LIMIT $8 OFFSET $9`,
    [...kosulParametreleri(s), dilim.sinir, dilim.atla, [...b.firmaSirasi], [...b.projeSirasi ?? []], [...b.kisiSirasi ?? []]],
  );
}

export function siparisGetir(db: Db, id: number): Promise<SiparisSatiri | null> {
  return db.tek<SiparisSatiri>(`${SECIM} WHERE s.id = $1`, [id]);
}

export function siparisleriGetir(db: Db, idler: number[]): Promise<SiparisSatiri[]> {
  return db.sorgu<SiparisSatiri>(`${SECIM} WHERE s.id = ANY($1::int[])`, [idler]);
}

export interface KalemSatiri {
  id: number;
  siparis_id: number;
  sira: number;
  malzeme_no: number;
  miktar: string;
  birim_fiyat: string | null;
  tutar: string | null;
  termin: string | null;
  aciklama: string | null;
  karsilama: KarsilamaYolu;
  eski_revizyon_gerekcesi: string | null;
  // 3996 a: sipariş biriminde girilen kalem; değilse dördü de null.
  siparis_birimi_id: number | null;
  siparis_birimi_adi: string | null;
  birim_miktari: string | null;
  birim_katsayisi: string | null;
  birim_fiyati: string | null;
  // 4612 a: kalemin projesi.
  proje_id: number | null;
}

const KALEM_SECIMI = `SELECT id, siparis_id, sira, malzeme_no, miktar, birim_fiyat, round(miktar * birim_fiyat, 2) AS tutar, termin, aciklama, karsilama, eski_revizyon_gerekcesi,
                             siparis_birimi_id, (SELECT b.ad FROM siparisler_siparis_birimi b WHERE b.id = siparis_birimi_id) AS siparis_birimi_adi,
                             birim_miktari, birim_katsayisi, birim_fiyati, proje_id
                        FROM siparisler_siparis_satiri`;

export function kalemler(db: Db, siparisId: number): Promise<KalemSatiri[]> {
  return db.sorgu<KalemSatiri>(`${KALEM_SECIMI} WHERE siparis_id = $1 ORDER BY sira`, [siparisId]);
}

// Liste sayfasındaki siparişlerin kalemleri tek sorguyla; boş listede sorgu atılmaz.
export async function siparislerinKalemleri(db: Db, siparisIdleri: readonly number[]): Promise<KalemSatiri[]> {
  if (siparisIdleri.length === 0) return [];
  return db.sorgu<KalemSatiri>(`${KALEM_SECIMI} WHERE siparis_id = ANY($1::int[]) ORDER BY siparis_id, sira`, [siparisIdleri]);
}

export function kalemleriGetir(db: Db, idler: number[]): Promise<KalemSatiri[]> {
  return db.sorgu<KalemSatiri>(`${KALEM_SECIMI} WHERE id = ANY($1::int[]) ORDER BY id`, [idler]);
}

// 3429-3 F3: onaylı, arşivde olmayan siparişlerin "Satın al" kalemleri (satın almanın ön talep kaynağı). Termin kalemin, yoksa siparişin.
export interface SatinAlinacakKalemSatiri {
  id: number; siparis_id: number; siparis_no: string; firma_id: number; malzeme_no: number; miktar: string; termin: string | null; karsilama: 'stok' | 'satin-al';
}
// Onaylı, arşivsiz siparişin emirsiz kalemleri (verilen yollar); idler verilirse yalnız onlar.
export function emirsizKalemler(db: Db, yollar: readonly ('stok' | 'satin-al')[], idler: readonly number[] | null = null): Promise<SatinAlinacakKalemSatiri[]> {
  return db.sorgu<SatinAlinacakKalemSatiri>(
    `SELECT k.id, k.siparis_id, s.no AS siparis_no, s.firma_id, k.malzeme_no, k.miktar::text AS miktar,
            to_char(coalesce(k.termin, s.termin), 'YYYY-MM-DD') AS termin, k.karsilama
       FROM siparisler_siparis_satiri k JOIN siparisler_siparis s ON s.id = k.siparis_id
      WHERE s.durum = 'onayli' AND s.arsiv_an IS NULL AND k.karsilama = ANY($1::text[]) AND ($2::int[] IS NULL OR k.id = ANY($2::int[]))
      ORDER BY coalesce(k.termin, s.termin), s.no, k.sira`,
    [[...yollar], idler === null ? null : [...idler]],
  );
}
export const satinAlinacakKalemler = (db: Db): Promise<SatinAlinacakKalemSatiri[]> => emirsizKalemler(db, ['satin-al']);

// 5548: onaylı, arşivsiz siparişin üretilecek kalemleri (ürün kapasite planı). Termin ve proje kalemin, yoksa siparişin.
export interface UretilecekKalemSatiri { id: number; malzeme_no: number; miktar: string; termin: string | null; proje_id: number | null }
// kapananProjeler verilirse açık kalemler yerine o projelerin kapanmış (ya da arşivlenmiş) siparişlerinin kalemleri okunur.
export function uretilecekKalemler(db: Db, kapananProjeler: readonly number[] | null): Promise<UretilecekKalemSatiri[]> {
  return db.sorgu<UretilecekKalemSatiri>(
    `SELECT k.id, k.malzeme_no, k.miktar::text AS miktar, to_char(coalesce(k.termin, s.termin), 'YYYY-MM-DD') AS termin, coalesce(k.proje_id, s.proje_id) AS proje_id
       FROM siparisler_siparis_satiri k JOIN siparisler_siparis s ON s.id = k.siparis_id
      WHERE k.karsilama = 'uret' AND k.malzeme_no IS NOT NULL
        AND CASE WHEN $1::int[] IS NULL THEN s.durum = 'onayli' AND s.arsiv_an IS NULL
                 ELSE coalesce(k.proje_id, s.proje_id) = ANY($1::int[]) AND (s.durum = 'kapandi' OR (s.durum = 'onayli' AND s.arsiv_an IS NOT NULL)) END
      ORDER BY coalesce(k.termin, s.termin), k.id`,
    [kapananProjeler],
  );
}

export interface SiparisKilidi {
  durum: SiparisDurumu; no: string; firma_id: number; surum: number; arsivde: boolean; proje_id: number | null;
  gecikme_ceza_orani: string | null; ceza_tavani_orani: string | null; odeme_vadesi_gun: number | null;
}

// Durum ve firma kilitlenerek okunur: eşzamanlı komutta kural güncel duruma göre işler.
export function siparisKilitle(db: Db, id: number): Promise<SiparisKilidi | null> {
  return db.tek<SiparisKilidi>(
    `SELECT durum, no, firma_id, surum, arsiv_an IS NOT NULL AS arsivde, gecikme_ceza_orani, ceza_tavani_orani, odeme_vadesi_gun, proje_id
       FROM siparisler_siparis WHERE id = $1 FOR UPDATE`, [id],
  );
}

export async function siparisVarMi(db: Db, id: number): Promise<boolean> {
  return (await db.tek('SELECT 1 AS var FROM siparisler_siparis WHERE id = $1', [id])) !== null;
}

export async function siparisNoVarMi(db: Db, no: string): Promise<boolean> {
  return (await db.tek('SELECT 1 AS var FROM siparisler_siparis WHERE no = $1', [no])) !== null;
}

// 4515 R1: Logo'dan geçmiş fiş alınırken olası çift sayım. Firmanın açık (taslak ya da onaylı, arşivsiz) siparişinde verilen kart ve
// miktarlardan biri varsa o siparişin numarası (en yenisi); yoksa null.
export async function acikSiparisEslesmesi(db: Db, firmaId: number, kalemler: readonly { malzemeNo: number; miktar: string }[]): Promise<string | null> {
  if (kalemler.length === 0) return null;
  const r = await db.tek<{ no: string }>(
    `SELECT s.no FROM siparisler_siparis s
      WHERE s.firma_id = $1 AND s.durum IN ('taslak', 'onayli') AND s.arsiv_an IS NULL
        AND EXISTS (SELECT 1 FROM siparisler_siparis_satiri k JOIN unnest($2::int[], $3::numeric[]) AS x(malzeme_no, miktar)
                      ON k.malzeme_no = x.malzeme_no AND k.miktar = x.miktar WHERE k.siparis_id = s.id)
      ORDER BY s.id DESC LIMIT 1`,
    [firmaId, kalemler.map((k) => k.malzemeNo), kalemler.map((k) => k.miktar)]);
  return r?.no ?? null;
}

// 4687 D2: teklifin geçerli kalem kümesi: kabul edilen sürümün kümesi, kabul yoksa son sürümünki, sürüm yoksa ilk küme. En yeni küme değildir:
// eski sürüm kabul edilip üstüne fiyat sürümü verildikten sonra kabul geri alınırsa son sürüm eski kümededir. t: siparisler_teklif'in takma adı.
const gecerliKume = (t: string): string => `coalesce((SELECT gv.kalem_kumesi FROM siparisler_teklif_surumu gv
  WHERE gv.teklif_id = ${t}.id AND (${t}.kabul_surumu IS NULL OR gv.surum_no = ${t}.kabul_surumu) ORDER BY gv.surum_no DESC LIMIT 1), 1)`;

// 4515 R1: teklifte aynı kural; açık teklif yeni, onay bekliyor, verildi, revizyon ya da kabul durumundadır.
export async function acikTeklifEslesmesi(db: Db, firmaId: number, kalemler: readonly { malzemeNo: number; miktar: string }[]): Promise<string | null> {
  if (kalemler.length === 0) return null;
  const r = await db.tek<{ no: string }>(
    `SELECT t.no FROM siparisler_teklif t
      WHERE t.firma_id = $1 AND t.durum IN ('yeni', 'onay-bekliyor', 'verildi', 'revizyon', 'kabul') AND t.arsiv_an IS NULL
        AND EXISTS (SELECT 1 FROM siparisler_teklif_satiri k JOIN unnest($2::int[], $3::numeric[]) AS x(malzeme_no, miktar)
                      ON k.malzeme_no = x.malzeme_no AND k.miktar = x.miktar WHERE k.teklif_id = t.id AND k.kalem_kumesi = ${gecerliKume('t')})
      ORDER BY t.id DESC LIMIT 1`,
    [firmaId, kalemler.map((k) => k.malzemeNo), kalemler.map((k) => k.miktar)]);
  return r?.no ?? null;
}

// 4422 D2 (Logo senkronu): Logo sırası kimliklerinin arkasındaki siparişlerin firmaları (sonucu bilinmeyen gönderimin firması).
export async function logoSiraFirmalari(db: Db, siraIdler: readonly number[]): Promise<number[]> {
  if (siraIdler.length === 0) return [];
  return (await db.sorgu<{ firmaId: number }>(
    `SELECT DISTINCT s.firma_id AS "firmaId" FROM siparisler_logo_gonderim g JOIN siparisler_siparis s ON s.id = g.siparis_id
      WHERE g.tur = 'siparis' AND g.id = ANY($1::int[])`, [siraIdler])).map((r) => r.firmaId);
}

// 4422 D4: aynısı teklif sıraları için.
export async function logoTeklifSiraFirmalari(db: Db, siraIdler: readonly number[]): Promise<number[]> {
  if (siraIdler.length === 0) return [];
  return (await db.sorgu<{ firmaId: number }>(
    `SELECT DISTINCT t.firma_id AS "firmaId" FROM siparisler_logo_gonderim g JOIN siparisler_teklif t ON t.id = g.teklif_id
      WHERE g.tur = 'teklif' AND g.id = ANY($1::int[])`, [siraIdler])).map((r) => r.firmaId);
}

export interface BaslikAlanlari {
  firmaId: number;
  // 3399 a: yalnız eklenirken yazılır; numara bu kodla verildiği için sonra değişmez.
  firmaKodu?: string | null;
  musteriSiparisNo: string | null;
  siparisTarihi: string;
  termin: string | null;
  // 4763: yalnız eklenirken yazılır; termini boş sipariş yalnız Logo'dan alınarak açılır (tablo kısıtı).
  logoTerminsiz?: boolean;
  paraBirimi: string;
  kdvOrani: string;
  odemeKosulu: string | null;
  aciklama: string | null;
  cezaOraniGun: string | null;
  cezaTavaniOrani: string | null;
  odemeVadesiGun: number | null;
}

export async function siparisEkle(db: Db, no: string, a: BaslikAlanlari, kisiId: number): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO siparisler_siparis (no, firma_id, musteri_siparis_no, siparis_tarihi, termin, para_birimi, kdv_orani, odeme_kosulu, aciklama, olusturan_id,
                                     gecikme_ceza_orani, ceza_tavani_orani, odeme_vadesi_gun, firma_kodu, logo_terminsiz)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING id`,
    [no, a.firmaId, a.musteriSiparisNo, a.siparisTarihi, a.termin, a.paraBirimi, a.kdvOrani, a.odemeKosulu, a.aciklama, kisiId, a.cezaOraniGun, a.cezaTavaniOrani,
     a.odemeVadesiGun, a.firmaKodu ?? null, a.logoTerminsiz ?? false],
  );
  if (satir === null) throw new Error('Sipariş eklenemedi');
  return satir.id;
}

// Sürüm tutmazsa satır dönmez; çağıran surumluGuncelle ile 404/409 ayırır. Yalnız taslak yazılır (servis kilitle denetler).
export function siparisGuncelle(db: Db, id: number, a: BaslikAlanlari, surum: number, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE siparisler_siparis
        SET firma_id = $2, musteri_siparis_no = $3, siparis_tarihi = $4, termin = $5, para_birimi = $6, kdv_orani = $7,
            odeme_kosulu = $8, aciklama = $9, guncelleyen_id = $10, guncelleme = now(), surum = surum + 1,
            gecikme_ceza_orani = $12, ceza_tavani_orani = $13, odeme_vadesi_gun = $14
      WHERE id = $1 AND surum = $11 AND durum = 'taslak' RETURNING id`,
    [id, a.firmaId, a.musteriSiparisNo, a.siparisTarihi, a.termin, a.paraBirimi, a.kdvOrani, a.odemeKosulu, a.aciklama, kisiId, surum,
     a.cezaOraniGun, a.cezaTavaniOrani, a.odemeVadesiGun],
  );
}

export interface KalemAlanlari {
  // Var olan kalemin kimliği (SIP-19); yalnız kilitli kalemde kullanılır.
  id?: number | undefined;
  malzemeNo: number;
  miktar: string;
  birimFiyat: string | null;
  termin: string | null;
  aciklama: string | null;
  // 3438 a: kart ailesinin yürürlükteki revizyonu değilse nedeni; yürürlükteki kartta null.
  eskiRevizyonGerekcesi?: string | null | undefined;
  partiler?: readonly { emirTuru: string; adet: string; rotaId?: number | null | undefined }[];
  // 4323 a: verilmezse kilitli kalemin takvimine dokunulmaz; yeni yazılan kalemde takvimsiz demektir.
  teslimTakvimi?: readonly { id?: number | undefined; adet: string; termin: string }[] | undefined;
  karsilama?: KarsilamaYolu | undefined;
  // 3996 a: kalem sipariş biriminde girildiyse girilen hal; miktar ve birimFiyat yukarıda kartın birimindedir.
  birimGirdisi?: { siparisBirimiId: number; miktar: string; katsayi: string; birimFiyat: string | null } | null | undefined;
  // 4612 a: kalemin projesi; kilitli (emre bağlı) kalemde değişmez.
  projeId?: number | null | undefined;
}

// Satırlar taslakta bütün olarak yeniden yazılır; sıra gövdedeki sıradır.
// SIP-19 (3254 a): `kilitliIdler` emre bağlı kalemlerdir; yerinde kalır, yalnız termini yazılır (sırası ve partileri kural gereği aynıdır).
// Öteki kalemler silinip gövdedeki sırayla yeniden yazılır; kilitli kalem sırasını koruduğu için sıra tekilliği çakışmaz.
export async function kalemleriYaz(
  db: Db, siparisId: number, kalemListesi: KalemAlanlari[], kilitliIdler: ReadonlySet<number> = new Set(),
): Promise<void> {
  const kilitli = [...kilitliIdler];
  await db.sorgu('DELETE FROM siparisler_siparis_satiri WHERE siparis_id = $1 AND NOT (id = ANY($2::int[]))', [siparisId, kilitli]);
  const yazilacak = kalemListesi.flatMap((k, i) => (k.id !== undefined && kilitliIdler.has(k.id) ? [] : [{ ...k, sira: i + 1 }]));
  for (const k of kalemListesi) {
    if (k.id === undefined || !kilitliIdler.has(k.id)) continue;
    await db.sorgu('UPDATE siparisler_siparis_satiri SET termin = $3 WHERE id = $1 AND siparis_id = $2', [k.id, siparisId, k.termin]);
    if (k.teslimTakvimi !== undefined) await takvimiYerindeYaz(db, k.id, k.teslimTakvimi);
  }
  await kalemleriEkle(db, siparisId, yazilacak);
}

// 4763: kalemler siparişin sonuna eklenir; var olan kalemlerin kimliği ve sırası değişmez. Çağıran siparişi kilitlemiştir.
export async function kalemleriSonaEkle(db: Db, siparisId: number, kalemListesi: readonly KalemAlanlari[]): Promise<void> {
  const son = await db.tek<{ sira: number }>('SELECT COALESCE(max(sira), 0)::int AS sira FROM siparisler_siparis_satiri WHERE siparis_id = $1', [siparisId]);
  await kalemleriEkle(db, siparisId, kalemListesi.map((k, i) => ({ ...k, sira: (son?.sira ?? 0) + i + 1 })));
}

export async function surumIlerlet(db: Db, id: number, kisiId: number): Promise<void> {
  await db.sorgu('UPDATE siparisler_siparis SET surum = surum + 1, guncelleyen_id = $2, guncelleme = now() WHERE id = $1', [id, kisiId]);
}

async function kalemleriEkle(db: Db, siparisId: number, yazilacak: readonly (KalemAlanlari & { sira: number })[]): Promise<void> {
  if (yazilacak.length === 0) return;
  await db.sorgu(
    `INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, termin, aciklama, karsilama, eski_revizyon_gerekcesi,
                                           siparis_birimi_id, birim_miktari, birim_katsayisi, birim_fiyati, proje_id)
     SELECT $1, k.sira, k.malzeme_no, k.miktar, k.birim_fiyat, k.termin, k.aciklama, k.karsilama, k.gerekce, k.birim_id, k.birim_miktari, k.katsayi, k.birim_fiyati,
            k.proje_id
       FROM unnest($2::int[], $3::int[], $4::numeric[], $5::numeric[], $6::date[], $7::text[], $8::text[], $9::text[],
                   $10::int[], $11::numeric[], $12::numeric[], $13::numeric[], $14::int[])
         AS k (sira, malzeme_no, miktar, birim_fiyat, termin, aciklama, karsilama, gerekce, birim_id, birim_miktari, katsayi, birim_fiyati, proje_id)`,
    [
      siparisId,
      yazilacak.map((k) => k.sira),
      yazilacak.map((k) => k.malzemeNo),
      yazilacak.map((k) => k.miktar),
      yazilacak.map((k) => k.birimFiyat),
      yazilacak.map((k) => k.termin),
      yazilacak.map((k) => k.aciklama),
      yazilacak.map((k) => k.karsilama ?? 'uret'),
      yazilacak.map((k) => k.eskiRevizyonGerekcesi ?? null),
      yazilacak.map((k) => k.birimGirdisi?.siparisBirimiId ?? null),
      yazilacak.map((k) => k.birimGirdisi?.miktar ?? null),
      yazilacak.map((k) => k.birimGirdisi?.katsayi ?? null),
      yazilacak.map((k) => k.birimGirdisi?.birimFiyat ?? null),
      yazilacak.map((k) => k.projeId ?? null),
    ],
  );
  // 4323 a: takvim de kalemin sırasıyla bağlanır; yeniden yazılan kalemin eski takvimi kalemle birlikte silinmiştir (emre bağlı değil).
  const takvim = yazilacak.flatMap((k) => (k.teslimTakvimi ?? []).map((t, j) => ({ kalemSira: k.sira, sira: j + 1, ...t })));
  if (takvim.length > 0) {
    await db.sorgu(
      `INSERT INTO siparisler_teslim_takvimi (satir_id, sira, adet, termin)
       SELECT s.id, t.sira, t.adet, t.termin
         FROM unnest($2::int[], $3::int[], $4::numeric[], $5::date[]) AS t (kalem_sira, sira, adet, termin)
         JOIN siparisler_siparis_satiri s ON s.siparis_id = $1 AND s.sira = t.kalem_sira`,
      [siparisId, takvim.map((t) => t.kalemSira), takvim.map((t) => t.sira), takvim.map((t) => t.adet), takvim.map((t) => t.termin)],
    );
  }
  // 3244 b: partiler kalemin sırasıyla bağlanır; boş liste yazılmaz (kalem tek seri partidir).
  const partiler = yazilacak.flatMap((k) => (k.partiler ?? []).map((p, j) => ({ kalemSira: k.sira, sira: j + 1, ...p })));
  if (partiler.length === 0) return;
  await db.sorgu(
    `INSERT INTO siparisler_siparis_satiri_parti (satir_id, sira, emir_turu, adet, rota_id)
     SELECT s.id, p.sira, p.emir_turu, p.adet, p.rota_id
       FROM unnest($2::int[], $3::int[], $4::text[], $5::numeric[], $6::int[]) AS p (kalem_sira, sira, emir_turu, adet, rota_id)
       JOIN siparisler_siparis_satiri s ON s.siparis_id = $1 AND s.sira = p.kalem_sira`,
    [
      siparisId, partiler.map((p) => p.kalemSira), partiler.map((p) => p.sira), partiler.map((p) => p.emirTuru), partiler.map((p) => p.adet),
      partiler.map((p) => p.rotaId ?? null),
    ],
  );
}

// 4323 a: emre bağlı kalemin takvimi satır kimliğiyle yerinde yazılır (Risk r1): kimlikli satır yeni sırasına, adedine ve terminine
// güncellenir, emrin bağı aynı satırda kalır; gövdede olmayan satır silinir (açık emre bağlıysa servis önce 409 verir, iptal emrin bağı
// boşalır); kimliksiz ya da bu kaleme ait olmayan kimlikli satır yeni eklenir. Sıra tekliği cümle sonunda denetlenir.
async function takvimiYerindeYaz(db: Db, satirId: number, takvim: readonly { id?: number | undefined; adet: string; termin: string }[]): Promise<void> {
  const satirlar = takvim.map((t, i) => ({ ...t, sira: i + 1 }));
  const kimlikli = satirlar.flatMap((t) => (t.id === undefined ? [] : [{ ...t, id: t.id }]));
  await db.sorgu('DELETE FROM siparisler_teslim_takvimi WHERE satir_id = $1 AND id <> ALL($2::int[])', [satirId, kimlikli.map((t) => t.id)]);
  const guncellenen = kimlikli.length === 0 ? new Set<number>() : new Set((await db.sorgu<{ id: number }>(
    `UPDATE siparisler_teslim_takvimi k SET sira = t.sira, adet = t.adet, termin = t.termin
       FROM unnest($2::int[], $3::int[], $4::numeric[], $5::date[]) AS t (id, sira, adet, termin)
      WHERE k.satir_id = $1 AND k.id = t.id RETURNING k.id`,
    [satirId, kimlikli.map((t) => t.id), kimlikli.map((t) => t.sira), kimlikli.map((t) => t.adet), kimlikli.map((t) => t.termin)],
  )).map((r) => r.id));
  const yeni = satirlar.filter((t) => t.id === undefined || !guncellenen.has(t.id));
  if (yeni.length === 0) return;
  await db.sorgu(
    `INSERT INTO siparisler_teslim_takvimi (satir_id, sira, adet, termin)
     SELECT $1, t.sira, t.adet, t.termin FROM unnest($2::int[], $3::numeric[], $4::date[]) AS t (sira, adet, termin)`,
    [satirId, yeni.map((t) => t.sira), yeni.map((t) => t.adet), yeni.map((t) => t.termin)],
  );
}

export interface TakvimSatiri { id: number; satir_id: number; sira: number; adet: string; termin: string }

export async function takvimSatirininKalemi(db: Db, takvimId: number): Promise<number | null> {
  return (await db.tek<{ satir: number }>('SELECT satir_id AS satir FROM siparisler_teslim_takvimi WHERE id = $1', [takvimId]))?.satir ?? null;
}
// 4323 D3b (Risk n1): Bölme takvim satırına parti bağlarken siparişi paylaşımlı kilitler; sipariş düzenlemesi (FOR UPDATE) bağdan önce
// ya da sonra sıraya girer, bağlı satırı görmeden silip bağı boşaltamaz. Sipariş kalemsizse boş.
export async function kalemTakviminiKilitle(db: Db, satirId: number): Promise<{ id: number; adet: string; termin: string }[]> {
  const s = await db.tek<{ id: number }>(
    'SELECT s.id FROM siparisler_siparis s JOIN siparisler_siparis_satiri k ON k.siparis_id = s.id WHERE k.id = $1 FOR SHARE OF s', [satirId]);
  if (s === null) return [];
  return db.sorgu(
    "SELECT id, adet::text AS adet, to_char(termin, 'YYYY-MM-DD') AS termin FROM siparisler_teslim_takvimi WHERE satir_id = $1 ORDER BY sira", [satirId]);
}
export function takvimleriGetir(db: Db, satirIdleri: readonly number[]): Promise<TakvimSatiri[]> {
  if (satirIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<TakvimSatiri>(
    'SELECT id, satir_id, sira, adet, termin FROM siparisler_teslim_takvimi WHERE satir_id = ANY($1::int[]) ORDER BY satir_id, sira',
    [[...satirIdleri]],
  );
}

export interface PartiSatiri { id: number; satir_id: number; sira: number; emir_turu: EmirTuru; adet: string; rota_id: number | null }

export function partileriGetir(db: Db, satirIdleri: readonly number[]): Promise<PartiSatiri[]> {
  if (satirIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<PartiSatiri>(
    'SELECT id, satir_id, sira, emir_turu, adet, rota_id FROM siparisler_siparis_satiri_parti WHERE satir_id = ANY($1::int[]) ORDER BY satir_id, sira',
    [[...satirIdleri]],
  );
}

export function durumYaz(
  db: Db, id: number, g: { hedef: SiparisDurumu; surum: number; kisiId: number; iptalNedeni: string | null },
): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE siparisler_siparis
        SET durum = $2, iptal_nedeni = $3,
            onaylayan_id = CASE WHEN $2 = 'onayli' THEN $4 WHEN $2 = 'taslak' THEN NULL ELSE onaylayan_id END,
            onay_zamani = CASE WHEN $2 = 'onayli' THEN now() WHEN $2 = 'taslak' THEN NULL ELSE onay_zamani END,
            guncelleyen_id = $4, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $5 RETURNING id`,
    [id, g.hedef, g.iptalNedeni, g.kisiId, g.surum],
  );
}

// 3425 a: arşiv yalnız görünürlüktür; durum ve iptal nedeni değişmez, sürüm artar.
export function siparisArsivYaz(db: Db, id: number, g: { surum: number; kisiId: number; arsivle: boolean }): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE siparisler_siparis
        SET arsiv_an = CASE WHEN $3 THEN now() END, arsivleyen_id = CASE WHEN $3 THEN $4::int END,
            guncelleyen_id = $4, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $2 RETURNING id`,
    [id, g.surum, g.arsivle, g.kisiId],
  );
}

// ---- Satış teklifi ----

export interface TeklifBaslikSatiri {
  id: number;
  no: string;
  durum: TeklifDurumu;
  firma_id: number;
  firma_kodu: string | null;
  baslik: string;
  para_birimi: string;
  istenen_tarih: string | null;
  aciklama: string | null;
  not_metni: string | null;
  kabul_surumu: number | null;
  siparis_id: number | null;
  son_surum_no: number | null;
  olusturma: string;
  guncelleme: string | null;
  surum: number;
  olusturan_id: number;
  guncelleyen_id: number | null;
  arsiv_an: string | null;
  arsivleyen_id: number | null;
  arsiv_nedeni: TeklifArsivNedeni | null;
  arsiv_notu: string | null;
  rfq_id: number | null;
  rfq_no: string | null;
  proje_id: number | null;
}

const TEKLIF_SECIMI = `SELECT t.id, t.no, t.durum, t.firma_id, t.firma_kodu, t.baslik, t.para_birimi, t.istenen_tarih, t.aciklama, t.not_metni, t.kabul_surumu, t.proje_id,
                              t.siparis_id, (SELECT max(v.surum_no) FROM siparisler_teklif_surumu v WHERE v.teklif_id = t.id)::int AS son_surum_no,
                              ${zamanMetni('t.olusturma')} AS olusturma, ${zamanMetni('t.guncelleme')} AS guncelleme, t.surum,
                              t.olusturan_id, t.guncelleyen_id, ${zamanMetni('t.arsiv_an')} AS arsiv_an, t.arsivleyen_id, t.arsiv_nedeni, t.arsiv_notu,
                              t.rfq_id, (SELECT r.no FROM siparisler_rfq r WHERE r.id = t.rfq_id) AS rfq_no
                         FROM siparisler_teklif t`;

// Teklifin geçerli sürümü (kabul edilen, yoksa son) ve KDV hariç tutarı; ikisi de çevredeki siparisler_teklif t'ye bağlıdır.
const GECERLI_SURUM = `LEFT JOIN LATERAL (SELECT x.id, x.surum_no, x.iskonto_orani FROM siparisler_teklif_surumu x
                           WHERE x.teklif_id = t.id AND (t.kabul_surumu IS NULL OR x.surum_no = t.kabul_surumu) ORDER BY x.surum_no DESC LIMIT 1) v ON true`;
const SURUM_TUTARI = `(SELECT sum(round(round(f.birim_fiyat * (100 - v.iskonto_orani) / 100, 4) * k.miktar, 2))::numeric(20,2)
               FROM siparisler_teklif_fiyati f JOIN siparisler_teklif_satiri k ON k.id = f.satir_id WHERE f.surum_id = v.id)`;

// Teklifin yürürlükteki onayları: geçerli sürümün iskonto (ya da başka nedenli) ve termin onayı. Onay bekleyen, fiyatı girilmemiş ve
// reddedilen teklifte yoktur; önceki sürümün onayı sayılmaz. Taslak teklif_id ile de bağlanır: surum_id'nin dizini yoktur, yalnız onunla
// her teklif bütün taslakları okurdu.
const TEKLIF_ONAYLARI = `(SELECT o.onaylayan_id, o.an, 'iskonto' AS ne, t.id AS teklif_id FROM siparisler_teklif t ${GECERLI_SURUM} JOIN siparisler_teklif_iskonto_onayi o ON o.surum_id = v.id
    WHERE t.durum NOT IN ('yeni', 'onay-bekliyor', 'red')
   UNION ALL
   SELECT p.onaylayan_id, p.onay_ani, 'termin', t.id FROM siparisler_teklif t ${GECERLI_SURUM}
     JOIN siparisler_teklif_plan_taslagi p ON p.teklif_id = t.id AND p.surum_id = v.id AND p.tur = 'satis' AND p.durum <> 'onay-bekliyor' AND p.onaylayan_id IS NOT NULL
    WHERE t.durum NOT IN ('yeni', 'onay-bekliyor', 'red'))`;
const sonTeklifOnaylayani = (teklifId: string): string =>
  `(SELECT y.onaylayan_id FROM ${TEKLIF_ONAYLARI} y WHERE y.teklif_id = ${teklifId} ORDER BY y.an DESC, y.ne DESC LIMIT 1)`;
export interface TeklifOnayiSatiri { teklif_id: number; onaylayan_id: number; an: string; ne: 'iskonto' | 'termin' }
export function tekliflerinOnaylari(db: Db, idler: readonly number[]): Promise<TeklifOnayiSatiri[]> {
  return idler.length === 0 ? Promise.resolve([]) : db.sorgu<TeklifOnayiSatiri>(
    `SELECT y.teklif_id, y.onaylayan_id, ${zamanMetni('y.an')} AS an, y.ne FROM ${TEKLIF_ONAYLARI} y WHERE y.teklif_id = ANY($1::int[]) ORDER BY y.an, y.ne`, [[...idler]]);
}

// Tutarı henüz olmayan teklif çoktur; para birimi boş sayılmazsa kendi biriminin içinde kalır, listenin sonuna düşmez.
const teklifTutarSirasi = (tutar: string, para: string): SiralamaSutunu =>
  ({ sql: tutar, tur: 'sayi', bosOlabilir: true, birim: `CASE WHEN ${tutar} IS NOT NULL THEN ${para} END`, islem: 'siparisler.fiyat-oku' });

export type TeklifSiralamasi = NonNullable<TeklifListesiSuzgeci['sirala']>;
export const TEKLIF_SIRALAMASI: SiralamaTanimi<TeklifSiralamasi> = {
  sutunlar: {
    no: { sql: 't.no', tur: 'metin' }, durum: durumSirasi('t.durum', TEKLIF_DURUMLARI), firma: adSirasi('firma_sirasi'),
    firmaKodu: { sql: 't.firma_kodu', tur: 'metin', bosOlabilir: true }, istenen: { sql: 't.istenen_tarih', tur: 'zaman', bosOlabilir: true },
    surum: { sql: '(SELECT max(sv.surum_no) FROM siparisler_teklif_surumu sv WHERE sv.teklif_id = t.id)', tur: 'sayi', bosOlabilir: true },
    olusturma: 't.olusturma', kaynak: { sql: `(${LOGODAN('teklif', 't')})::int`, tur: 'sayi' }, proje: adSirasi('proje_sirasi'),
    tutar: teklifTutarSirasi(`(SELECT ${SURUM_TUTARI} FROM (SELECT 1) tek ${GECERLI_SURUM})`, 't.para_birimi'),
    siparis: { sql: '(SELECT s.no FROM siparisler_siparis s WHERE s.id = t.siparis_id)', tur: 'metin', bosOlabilir: true },
    musteriSiparisNo: { sql: '(SELECT s.musteri_siparis_no FROM siparisler_siparis s WHERE s.id = t.siparis_id)', tur: 'metin', bosOlabilir: true },
    musteriRfqNo: { sql: '(SELECT r.musteri_rfq_no FROM siparisler_rfq r WHERE r.id = t.rfq_id)', tur: 'metin', bosOlabilir: true },
    kayitIzi: { sql: 'coalesce(t.guncelleme, t.olusturma)', tur: 'zaman' }, onaylayan: adSirasi('kisi_sirasi'),
  },
  ikincil: 't.id',
  varsayilan: { sutun: 't.olusturma', yon: 'azalan' },
};

const TEKLIF_KOSULU = `WHERE ($1::int[] IS NULL OR t.id = ANY($1::int[]))
                         AND ($2::text IS NULL OR t.durum = $2) AND ($3::int IS NULL OR t.firma_id = $3)
                         AND (t.arsiv_an IS NOT NULL) = $4
                         AND ($5::int IS NULL OR EXISTS (SELECT 1 FROM siparisler_teklif_satiri k WHERE k.teklif_id = t.id AND k.kalem_kumesi = ${gecerliKume('t')} AND k.malzeme_no = $5))`;
// 3854: malzemeNo null süzmez; verilirse yalnız bu kartı talep satırında taşıyanlar.
export interface TeklifSuzgeci { eslesen: readonly number[] | null; durum: TeklifDurumu | null; firmaId: number | null; arsiv: boolean; malzemeNo: number | null }
const teklifParametreleri = (s: TeklifSuzgeci): unknown[] => [s.eslesen === null ? null : [...s.eslesen], s.durum, s.firmaId, s.arsiv, s.malzemeNo];

export async function teklifSay(db: Db, s: TeklifSuzgeci): Promise<number> {
  const satir = await db.tek<{ toplam: number }>(`SELECT count(*)::int AS toplam FROM siparisler_teklif t ${TEKLIF_KOSULU}`, teklifParametreleri(s));
  return satir?.toplam ?? 0;
}

export function teklifSatirlari(db: Db, s: TeklifSuzgeci, siralama: SiralamaIstegi<TeklifSiralamasi>, b: SiralamaBaglami, dilim: Dilim): Promise<TeklifBaslikSatiri[]> {
  return db.sorgu<TeklifBaslikSatiri>(
    `${TEKLIF_SECIMI} ${adSirasiBirlesimi('firma_sirasi', 8, 't.firma_id')} ${adSirasiBirlesimi('proje_sirasi', 9, 't.proje_id')} ${adSirasiBirlesimi('kisi_sirasi', 10, sonTeklifOnaylayani('t.id'))} ${TEKLIF_KOSULU}
      ORDER BY ${siralamaSql(TEKLIF_SIRALAMASI, siralama, b.kullanici)} LIMIT $6 OFFSET $7`,
    [...teklifParametreleri(s), dilim.sinir, dilim.atla, [...b.firmaSirasi], [...b.projeSirasi ?? []], [...b.kisiSirasi ?? []]],
  );
}

// 4763 S6: gerçek teklifler ile henüz teklif olmamış Logo teklifleri tek sıralama ve sayfada; anahtar kuralı siparişlerdeki gibidir.
export interface BirlesikTeklifKaynagi {
  suzgec: TeklifSuzgeci;
  // null: bütün teklifler; dizi: yalnız Logo'da sonradan değişmiş olanlar.
  degisenler: readonly number[] | null;
  tekliflerDahil: boolean;
  logodan: boolean | null;
  belgeler: readonly {
    logoKayitNo: number; no: string; tarih: string; termin: string | null; hal: LogoBekleyenHali; firmaId: number | null; firma: string | null;
    tutar: string | null; paraBirimi: string | null; musteriSiparisNo: string | null;
  }[];
}
const BIRLESIK_TEKLIF = `WITH b AS (
  SELECT t.id::bigint AS anahtar, t.no, t.olusturma, t.durum, t.firma_id, NULL::text AS firma, t.firma_kodu, t.istenen_tarih AS istenen,
         ${LOGODAN('teklif', 't')} AS logodan, t.proje_id, NULL::numeric AS tutar, t.para_birimi, t.siparis_id, t.rfq_id, NULL::text AS musteri_siparis_no,
         coalesce(t.guncelleme, t.olusturma) AS son_iz
    FROM siparisler_teklif t ${TEKLIF_KOSULU} AND $6::boolean AND ($7::int[] IS NULL OR t.id = ANY($7::int[]))
     AND ($9::boolean IS NULL OR ${LOGODAN('teklif', 't')} = $9)
  UNION ALL
  SELECT -x."logoKayitNo", x.no, x.tarih::timestamp AT TIME ZONE 'Europe/Istanbul', x.hal, x."firmaId", x.firma, NULL, x.termin,
         true, NULL, x.tutar, x."paraBirimi", NULL, NULL, x."musteriSiparisNo", NULL
    FROM jsonb_to_recordset($8::jsonb) AS x("logoKayitNo" bigint, no text, tarih date, hal text, "firmaId" int, firma text, termin date, tutar numeric, "paraBirimi" text, "musteriSiparisNo" text)
)`;
const BIRLESIK_TEKLIF_SIRALAMASI: SiralamaTanimi<TeklifSiralamasi> = {
  sutunlar: {
    no: { sql: 'b.no', tur: 'metin' }, durum: durumSirasi('b.durum', [...LOGO_BEKLEYEN_HALLERI.filter((h) => h !== 'iptal'), ...TEKLIF_DURUMLARI, 'iptal']),
    firma: { sql: 'coalesce(f.ad, b.firma)', tur: 'metin', bosOlabilir: true }, firmaKodu: { sql: 'b.firma_kodu', tur: 'metin', bosOlabilir: true },
    istenen: { sql: 'b.istenen', tur: 'zaman', bosOlabilir: true },
    surum: { sql: '(SELECT max(sv.surum_no) FROM siparisler_teklif_surumu sv WHERE sv.teklif_id = b.anahtar)', tur: 'sayi', bosOlabilir: true },
    olusturma: 'b.olusturma', kaynak: { sql: 'b.logodan::int', tur: 'sayi' }, proje: adSirasi('proje_sirasi'),
    tutar: teklifTutarSirasi(`coalesce(b.tutar, (SELECT ${SURUM_TUTARI} FROM siparisler_teklif t ${GECERLI_SURUM} WHERE t.id = b.anahtar))`, 'b.para_birimi'),
    siparis: { sql: '(SELECT s.no FROM siparisler_siparis s WHERE s.id = b.siparis_id)', tur: 'metin', bosOlabilir: true },
    musteriSiparisNo: { sql: 'coalesce(b.musteri_siparis_no, (SELECT s.musteri_siparis_no FROM siparisler_siparis s WHERE s.id = b.siparis_id))', tur: 'metin', bosOlabilir: true },
    musteriRfqNo: { sql: '(SELECT r.musteri_rfq_no FROM siparisler_rfq r WHERE r.id = b.rfq_id)', tur: 'metin', bosOlabilir: true },
    kayitIzi: { sql: 'b.son_iz', tur: 'zaman', bosOlabilir: true }, onaylayan: adSirasi('kisi_sirasi'),
  },
  ikincil: 'b.anahtar',
  varsayilan: { sutun: 'b.olusturma', yon: 'azalan' },
};
const birlesikTeklifParametreleri = (k: BirlesikTeklifKaynagi): unknown[] =>
  [...teklifParametreleri(k.suzgec), k.tekliflerDahil, k.degisenler === null ? null : [...k.degisenler], JSON.stringify(k.belgeler), k.logodan];
export async function birlesikTeklifSay(db: Db, k: BirlesikTeklifKaynagi): Promise<number> {
  return (await db.tek<{ n: number }>(`${BIRLESIK_TEKLIF} SELECT count(*)::int AS n FROM b`, birlesikTeklifParametreleri(k)))?.n ?? 0;
}
export async function birlesikTeklifAnahtarlari(db: Db, k: BirlesikTeklifKaynagi, siralama: SiralamaIstegi<TeklifSiralamasi>, s: BirlesikSiralamaBaglami, dilim: Dilim): Promise<number[]> {
  return (await db.sorgu<{ anahtar: number }>(
    `${BIRLESIK_TEKLIF} SELECT b.anahtar::float8 AS anahtar FROM b LEFT JOIN unnest($12::int[], $13::text[]) AS f(id, ad) ON f.id = b.firma_id ${adSirasiBirlesimi('proje_sirasi', 14, 'b.proje_id')} ${adSirasiBirlesimi('kisi_sirasi', 15, sonTeklifOnaylayani('b.anahtar'))}
      ORDER BY ${siralamaSql(BIRLESIK_TEKLIF_SIRALAMASI, siralama, s.kullanici)} LIMIT $10 OFFSET $11`,
    [...birlesikTeklifParametreleri(k), dilim.sinir, dilim.atla, [...s.firmalar.keys()], [...s.firmalar.values()], [...s.projeSirasi], [...s.kisiSirasi]],
  )).map((r) => r.anahtar);
}
export function tekliflerKimlikle(db: Db, idler: readonly number[]): Promise<TeklifBaslikSatiri[]> {
  return idler.length === 0 ? Promise.resolve([]) : db.sorgu<TeklifBaslikSatiri>(`${TEKLIF_SECIMI} WHERE t.id = ANY($1::int[])`, [idler]);
}

// Teklif listesinin satır bilgileri. Tutar geçerli sürümündür (kabul edilen, yoksa son), KDV hariç; sürümsüz teklifte null.
export interface TeklifListeBilgisi { id: number; tutar: string | null; tutar_surumu: number | null; musteri_rfq_no: string | null; siparis_no: string | null; musteri_siparis_no: string | null }
export function teklifListeBilgileri(db: Db, idler: readonly number[]): Promise<TeklifListeBilgisi[]> {
  return idler.length === 0 ? Promise.resolve([]) : db.sorgu<TeklifListeBilgisi>(
    `SELECT t.id, v.surum_no AS tutar_surumu, r.musteri_rfq_no, s.no AS siparis_no, s.musteri_siparis_no,
            ${SURUM_TUTARI} AS tutar
       FROM siparisler_teklif t LEFT JOIN siparisler_rfq r ON r.id = t.rfq_id LEFT JOIN siparisler_siparis s ON s.id = t.siparis_id
       ${GECERLI_SURUM}
      WHERE t.id = ANY($1::int[])`, [[...idler]]);
}
export function tekliflerinKalemleri(db: Db, idler: readonly number[]): Promise<TalepSatiri[]> {
  return idler.length === 0 ? Promise.resolve([]) : db.sorgu<TalepSatiri>(
    `SELECT r.id, r.teklif_id, r.sira, r.malzeme_no, r.tanim, r.miktar, r.birim, r.yerlilik_orani, r.proje_id, r.kalem_kumesi,
            r.siparis_birimi_id, b.ad AS siparis_birimi_adi, r.birim_miktari::text AS birim_miktari, r.birim_katsayisi::text AS birim_katsayisi
       FROM siparisler_teklif_satiri r JOIN siparisler_teklif t ON t.id = r.teklif_id LEFT JOIN siparisler_siparis_birimi b ON b.id = r.siparis_birimi_id
      WHERE r.teklif_id = ANY($1::int[]) AND r.kalem_kumesi = ${gecerliKume('t')} ORDER BY r.teklif_id, r.sira`, [[...idler]]);
}

export function teklifDurumlariniBul(db: Db, idler: number[]): Promise<{ id: number; durum: TeklifDurumu }[]> {
  return db.sorgu<{ id: number; durum: TeklifDurumu }>('SELECT id, durum FROM siparisler_teklif WHERE id = ANY($1::int[])', [idler]);
}

export function teklifGetir(db: Db, id: number): Promise<TeklifBaslikSatiri | null> {
  return db.tek<TeklifBaslikSatiri>(`${TEKLIF_SECIMI} WHERE t.id = $1`, [id]);
}

export async function rfqMusteriNo(db: Db, rfqId: number): Promise<string | null> {
  return (await db.tek<{ musteri_rfq_no: string | null }>('SELECT musteri_rfq_no FROM siparisler_rfq WHERE id = $1', [rfqId]))?.musteri_rfq_no ?? null;
}

export interface KilitliTeklif {
  no: string; durum: TeklifDurumu; firma_id: number; firma_kodu: string | null; baslik: string; para_birimi: string; olusturan_id: number; arsivde: boolean; surum: number;
  kabul_surumu: number | null; siparis_id: number | null; proje_id: number | null; not_metni: string | null;
}
export function teklifKilitle(db: Db, id: number): Promise<KilitliTeklif | null> {
  return db.tek<KilitliTeklif>(
    `SELECT no, durum, firma_id, firma_kodu, baslik, para_birimi, olusturan_id, arsiv_an IS NOT NULL AS arsivde, surum, kabul_surumu, siparis_id, proje_id, not_metni
       FROM siparisler_teklif WHERE id = $1 FOR UPDATE`, [id],
  );
}

export async function teklifVarMi(db: Db, id: number): Promise<boolean> {
  return (await db.tek('SELECT 1 AS var FROM siparisler_teklif WHERE id = $1', [id])) !== null;
}

export async function teklifNoVarMi(db: Db, no: string): Promise<boolean> {
  return (await db.tek('SELECT 1 AS var FROM siparisler_teklif WHERE no = $1', [no])) !== null;
}

export interface TeklifAlanlari {
  firmaId: number;
  // 3399 a: yalnız eklenirken yazılır; numara bu kodla verildiği için sonra değişmez.
  firmaKodu?: string | null;
  baslik: string;
  paraBirimi: string;
  istenenTarih: string | null;
  aciklama: string | null;
}

export async function teklifEkle(db: Db, no: string, a: TeklifAlanlari, kisiId: number): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO siparisler_teklif (no, firma_id, baslik, para_birimi, istenen_tarih, aciklama, olusturan_id, firma_kodu)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [no, a.firmaId, a.baslik, a.paraBirimi, a.istenenTarih, a.aciklama, kisiId, a.firmaKodu ?? null],
  );
  if (satir === null) throw new Error('Teklif eklenemedi');
  return satir.id;
}

export function teklifGuncelle(db: Db, id: number, a: TeklifAlanlari, surum: number, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE siparisler_teklif
        SET firma_id = $2, baslik = $3, para_birimi = $4, istenen_tarih = $5, aciklama = $6,
            guncelleyen_id = $7, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $8 AND durum = 'yeni' RETURNING id`,
    [id, a.firmaId, a.baslik, a.paraBirimi, a.istenenTarih, a.aciklama, kisiId, surum],
  );
}

// 4687 D2: verilmiş teklifin istenen tarihi ve açıklaması; teklif formuna basılmaz. Kayıt sürümünü aynı işlemdeki durum yazımı artırır.
export async function teklifTarihVeAciklamaYaz(db: Db, id: number, g: { istenenTarih: string | null; aciklama: string | null }): Promise<void> {
  await db.sorgu('UPDATE siparisler_teklif SET istenen_tarih = $2, aciklama = $3 WHERE id = $1', [id, g.istenenTarih, g.aciklama]);
}

export interface TalepSatiri {
  id: number; teklif_id: number; sira: number; malzeme_no: number | null; tanim: string; miktar: string; birim: string | null; yerlilik_orani: string | null;
  // 4341: satış biriminde girilen hal (üçü birlikte dolu ya da boş) ve birimin bugünkü adı.
  siparis_birimi_id: number | null; siparis_birimi_adi: string | null; birim_miktari: string | null; birim_katsayisi: string | null;
  proje_id: number | null;
  aciklama: string | null; musteri_kodu: string | null;
  kalem_kumesi: number;
}

// Bütün kümelerin kalemleri; "gecerli" geçerli kümeyi ayırır, eski kümeler yalnız kendi sürümlerinin kaydıdır.
export function butunTalepSatirlari(db: Db, teklifId: number): Promise<(TalepSatiri & { gecerli: boolean })[]> {
  return db.sorgu<TalepSatiri & { gecerli: boolean }>(
    `SELECT r.id, r.teklif_id, r.sira, r.malzeme_no, r.tanim, r.miktar, r.birim, r.yerlilik_orani, r.proje_id, r.aciklama, r.musteri_kodu, r.kalem_kumesi, r.kalem_kumesi = ${gecerliKume('t')} AS gecerli,
            r.siparis_birimi_id, b.ad AS siparis_birimi_adi, r.birim_miktari::text AS birim_miktari, r.birim_katsayisi::text AS birim_katsayisi
       FROM siparisler_teklif_satiri r JOIN siparisler_teklif t ON t.id = r.teklif_id LEFT JOIN siparisler_siparis_birimi b ON b.id = r.siparis_birimi_id
      WHERE r.teklif_id = $1 ORDER BY r.kalem_kumesi, r.sira`, [teklifId],
  );
}

export async function talepSatirlari(db: Db, teklifId: number): Promise<TalepSatiri[]> {
  return (await butunTalepSatirlari(db, teklifId)).filter((r) => r.gecerli);
}

export interface YazilacakTalepSatiri {
  malzemeNo: number | null; tanim: string; miktar: string; birim: string | null; yerlilikOrani: string | null;
  birimGirdisi: { siparisBirimiId: number; miktar: string; katsayi: string } | null;
  aciklama: string | null; musteriKodu: string | null;
}

export async function talepSatirlariniYaz(
  db: Db, teklifId: number, satirlar: readonly YazilacakTalepSatiri[], projeler: readonly (number | null)[] = [],
): Promise<void> {
  await db.sorgu('DELETE FROM siparisler_teklif_satiri WHERE teklif_id = $1', [teklifId]);
  await talepSatirlariEkle(db, teklifId, 1, satirlar, projeler);
}

export async function enYeniKalemKumesi(db: Db, teklifId: number): Promise<number> {
  return (await db.tek<{ kume: number }>('SELECT coalesce(max(kalem_kumesi), 0)::int AS kume FROM siparisler_teklif_satiri WHERE teklif_id = $1', [teklifId]))?.kume ?? 0;
}

// Yazılan satırların kimlikleri, verilen sırayla.
export async function talepSatirlariEkle(
  db: Db, teklifId: number, kalemKumesi: number, satirlar: readonly YazilacakTalepSatiri[], projeler: readonly (number | null)[],
): Promise<number[]> {
  const eklenen = await db.sorgu<{ id: number; sira: number }>(
    `INSERT INTO siparisler_teklif_satiri (teklif_id, sira, malzeme_no, tanim, miktar, birim, yerlilik_orani, siparis_birimi_id, birim_miktari, birim_katsayisi, proje_id, aciklama, musteri_kodu, kalem_kumesi)
     SELECT $1, k.sira, k.malzeme_no, k.tanim, k.miktar, k.birim, k.yerlilik_orani, k.siparis_birimi_id, k.birim_miktari, k.birim_katsayisi, k.proje_id, k.aciklama, k.musteri_kodu, $14
       FROM unnest($2::int[], $3::int[], $4::text[], $5::numeric[], $6::text[], $7::numeric[], $8::int[], $9::numeric[], $10::numeric[], $11::int[], $12::text[], $13::text[])
            AS k (sira, malzeme_no, tanim, miktar, birim, yerlilik_orani, siparis_birimi_id, birim_miktari, birim_katsayisi, proje_id, aciklama, musteri_kodu)
     RETURNING id, sira`,
    [teklifId, satirlar.map((_, i) => i + 1), satirlar.map((s) => s.malzemeNo), satirlar.map((s) => s.tanim), satirlar.map((s) => s.miktar),
      satirlar.map((s) => s.birim), satirlar.map((s) => s.yerlilikOrani), satirlar.map((s) => s.birimGirdisi?.siparisBirimiId ?? null),
      satirlar.map((s) => s.birimGirdisi?.miktar ?? null), satirlar.map((s) => s.birimGirdisi?.katsayi ?? null), satirlar.map((_, i) => projeler[i] ?? null),
      satirlar.map((s) => s.aciklama), satirlar.map((s) => s.musteriKodu), kalemKumesi],
  );
  return eklenen.sort((x, y) => x.sira - y.sira).map((r) => r.id);
}

// 4612 a: teklifin başlık ve kalem projesi.
export async function teklifProjeYaz(db: Db, id: number, projeId: number | null): Promise<void> {
  await db.sorgu('UPDATE siparisler_teklif SET proje_id = $2 WHERE id = $1', [id, projeId]);
}

export async function kalemProjeleriniYaz(db: Db, teklifId: number, kalemler: readonly { satirId: number; projeId: number }[]): Promise<void> {
  if (kalemler.length === 0) return;
  await db.sorgu(
    `UPDATE siparisler_teklif_satiri r SET proje_id = k.proje_id
       FROM unnest($2::int[], $3::int[]) AS k (satir_id, proje_id) WHERE r.id = k.satir_id AND r.teklif_id = $1`,
    [teklifId, kalemler.map((k) => k.satirId), kalemler.map((k) => k.projeId)],
  );
}

export async function projeyeBagliTeklifVarMi(db: Db, projeId: number): Promise<boolean> {
  return (await db.tek(
    `SELECT 1 AS var WHERE EXISTS (SELECT 1 FROM siparisler_teklif WHERE proje_id = $1)
        OR EXISTS (SELECT 1 FROM siparisler_teklif_satiri WHERE proje_id = $1)`, [projeId],
  )) !== null;
}

export async function teklifProjeleri(db: Db, teklifId: number): Promise<number[]> {
  return (await db.sorgu<{ proje_id: number }>(
    `SELECT proje_id FROM siparisler_teklif WHERE id = $1 AND proje_id IS NOT NULL
     UNION SELECT proje_id FROM siparisler_teklif_satiri WHERE teklif_id = $1 AND proje_id IS NOT NULL`, [teklifId],
  )).map((r) => r.proje_id);
}

// 4612 a: projenin teklif sonucu; projeye bağlı (başlık ya da kalem) en son teklifin durumu ve arşivi.
// 4612 a (D3c): projenin (başlık ya da kalem) bütün satış siparişleri iptalse en son iptal edilenin numarası.
export function projeSiparisIptalleri(db: Db, projeIdler: readonly number[]): Promise<{ proje_id: number; siparis_no: string }[]> {
  return db.sorgu<{ proje_id: number; siparis_no: string }>(
    `SELECT b.proje_id, (array_agg(s.no ORDER BY s.olusturma DESC, s.id DESC))[1] AS siparis_no
       FROM (SELECT proje_id, id AS siparis_id FROM siparisler_siparis WHERE proje_id = ANY($1::int[])
             UNION SELECT proje_id, siparis_id FROM siparisler_siparis_satiri WHERE proje_id = ANY($1::int[])) b
       JOIN siparisler_siparis s ON s.id = b.siparis_id
      GROUP BY b.proje_id HAVING bool_and(s.durum = 'iptal')`, [projeIdler],
  );
}

export interface ProjeTeklifSonucu { proje_id: number; teklif_no: string; durum: TeklifDurumu; arsivde: boolean }
export function projeTeklifSonuclari(db: Db, projeIdler: readonly number[]): Promise<ProjeTeklifSonucu[]> {
  return db.sorgu<ProjeTeklifSonucu>(
    `SELECT DISTINCT ON (b.proje_id) b.proje_id, t.no AS teklif_no, t.durum, t.arsiv_an IS NOT NULL AS arsivde
       FROM (SELECT proje_id, id AS teklif_id FROM siparisler_teklif WHERE proje_id = ANY($1::int[])
             UNION SELECT k.proje_id, k.teklif_id FROM siparisler_teklif_satiri k JOIN siparisler_teklif kt ON kt.id = k.teklif_id
                     WHERE k.proje_id = ANY($1::int[]) AND k.kalem_kumesi = ${gecerliKume('kt')}) b
       JOIN siparisler_teklif t ON t.id = b.teklif_id
      ORDER BY b.proje_id, t.olusturma DESC, t.id DESC`, [projeIdler],
  );
}

// Karta bağlanan satırın birimi kartın birimidir (karta bağlı kalemde birim yazılmaz); kartsızken seçilen birim
// kartın birim kümesinde olmayabilir ve Logo'ya yanlış birim gitmesin diye bırakılır.
export function kartBagla(db: Db, teklifId: number, satirId: number, malzemeNo: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    'UPDATE siparisler_teklif_satiri SET malzeme_no = $3, birim = NULL WHERE id = $2 AND teklif_id = $1 RETURNING id', [teklifId, satirId, malzemeNo],
  );
}

export interface TeklifSurumSatiri {
  id: number;
  surum_no: number;
  iskonto_orani: string;
  teslim_gun: number | null;
  termin_tarihi: string | null;
  odeme_kosulu: string | null;
  gecerlilik: string | null;
  aciklama: string | null;
  olusturma: string;
  toplam: string;
  kdv_orani: string | null;
  kdv_tutari: string | null;
  genel_toplam: string | null;
  onaylayan_id: number | null;
  onay_ani: string | null;
  kalem_kumesi: number;
  // 4935: iskontodan başka onay nedenleri; satırı olmayan sürümde neden_var yanlış, ötekiler null.
  neden_var: boolean;
  indirim: string | null;
  neden_tutari: string | null;
  sinir: string | null;
  sinir_para_birimi: string | null;
  kur: string | null;
  sinir_kuru: string | null;
  kur_gunu: string | null;
}

export function teklifSurumleri(db: Db, teklifId: number): Promise<TeklifSurumSatiri[]> {
  return db.sorgu<TeklifSurumSatiri>(
    `SELECT v.id, v.surum_no, v.kalem_kumesi, v.iskonto_orani, v.teslim_gun, v.termin_tarihi, v.odeme_kosulu, v.gecerlilik, v.aciklama, ${zamanMetni('v.olusturma')} AS olusturma,
            o.onaylayan_id, ${zamanMetni('o.an')} AS onay_ani, t.toplam, v.kdv_orani,
            round(t.toplam * v.kdv_orani / 100, 2)::numeric(20,2) AS kdv_tutari,
            (t.toplam + round(t.toplam * v.kdv_orani / 100, 2))::numeric(20,2) AS genel_toplam,
            n.surum_id IS NOT NULL AS neden_var, n.indirim, n.tutar AS neden_tutari, n.sinir, n.sinir_para_birimi, n.kur, n.sinir_kuru, n.kur_gunu::text AS kur_gunu
       FROM siparisler_teklif_surumu v LEFT JOIN siparisler_teklif_iskonto_onayi o ON o.surum_id = v.id
       LEFT JOIN siparisler_teklif_onay_nedeni n ON n.surum_id = v.id
      CROSS JOIN LATERAL (SELECT coalesce(sum(round(round(f.birim_fiyat * (100 - v.iskonto_orani) / 100, 4) * r.miktar, 2)), 0)::numeric(20,2) AS toplam
               FROM siparisler_teklif_fiyati f JOIN siparisler_teklif_satiri r ON r.id = f.satir_id WHERE f.surum_id = v.id) t
      WHERE v.teklif_id = $1 ORDER BY v.surum_no`, [teklifId],
  );
}

// 3478: onay sonucu siparişi açana gider.
export async function siparisiAcan(db: Db, siparisId: number): Promise<number | null> {
  const [s] = await db.sorgu<{ olusturan_id: number }>('SELECT olusturan_id FROM siparisler_siparis WHERE id = $1', [siparisId]);
  return s?.olusturan_id ?? null;
}

export async function sonSurumuVeren(db: Db, teklifId: number): Promise<number | null> {
  const [s] = await db.sorgu<{ olusturan_id: number }>(
    'SELECT olusturan_id FROM siparisler_teklif_surumu WHERE teklif_id = $1 ORDER BY surum_no DESC LIMIT 1', [teklifId]);
  return s?.olusturan_id ?? null;
}

export async function iskontoOnayiEkle(db: Db, teklifId: number, kisiId: number): Promise<void> {
  await db.sorgu(
    `INSERT INTO siparisler_teklif_iskonto_onayi (surum_id, onaylayan_id)
     SELECT id, $2 FROM siparisler_teklif_surumu WHERE teklif_id = $1 ORDER BY surum_no DESC LIMIT 1`,
    [teklifId, kisiId],
  );
}

export interface FiyatSatiri { surum_id: number; satir_id: number; birim_fiyat: string; iskontolu_fiyat: string; tutar: string; birim_fiyati: string | null }

// İskontolu fiyat dört ondalığa, tutar iki ondalığa yuvarlanır.
export function teklifFiyatlari(db: Db, teklifId: number): Promise<FiyatSatiri[]> {
  return db.sorgu<FiyatSatiri>(
    `SELECT f.surum_id, f.satir_id, f.birim_fiyat, f.birim_fiyati::text AS birim_fiyati,
            round(f.birim_fiyat * (100 - v.iskonto_orani) / 100, 4) AS iskontolu_fiyat,
            round(round(f.birim_fiyat * (100 - v.iskonto_orani) / 100, 4) * r.miktar, 2) AS tutar
       FROM siparisler_teklif_fiyati f
       JOIN siparisler_teklif_surumu v ON v.id = f.surum_id
       JOIN siparisler_teklif_satiri r ON r.id = f.satir_id
      WHERE v.teklif_id = $1
      ORDER BY v.surum_no, r.sira`, [teklifId],
  );
}

export async function surumEkle(
  db: Db, teklifId: number,
  g: {
    iskontoOrani: string; kdvOrani: string | null; teslimGun: number | null; terminTarihi: string | null; odemeKosulu: string | null; gecerlilik: string | null;
    aciklama: string | null;
  },
  fiyatlar: { satirId: number; birimFiyat: string; birimFiyati: string | null }[], kalemKumesi: number, kisiId: number,
): Promise<{ id: number; surumNo: number }> {
  const satir = await db.tek<{ id: number; surum_no: number }>(
    `INSERT INTO siparisler_teklif_surumu (teklif_id, surum_no, iskonto_orani, teslim_gun, termin_tarihi, odeme_kosulu, gecerlilik, aciklama, olusturan_id, kdv_orani, kalem_kumesi)
     SELECT $1, coalesce(max(surum_no), 0) + 1, $2, $3, $4, $5, $6, $7, $8, $9, $10 FROM siparisler_teklif_surumu WHERE teklif_id = $1
     RETURNING id, surum_no`,
    [teklifId, g.iskontoOrani, g.teslimGun, g.terminTarihi, g.odemeKosulu, g.gecerlilik, g.aciklama, kisiId, g.kdvOrani, kalemKumesi],
  );
  if (satir === null) throw new Error('Teklif sürümü eklenemedi');
  await db.sorgu(
    `INSERT INTO siparisler_teklif_fiyati (surum_id, satir_id, birim_fiyat, birim_fiyati, kalem_kumesi)
     SELECT $1, k.satir_id, k.birim_fiyat, k.birim_fiyati, $5 FROM unnest($2::int[], $3::numeric[], $4::numeric[]) AS k (satir_id, birim_fiyat, birim_fiyati)`,
    [satir.id, fiyatlar.map((f) => f.satirId), fiyatlar.map((f) => f.birimFiyat), fiyatlar.map((f) => f.birimFiyati), kalemKumesi],
  );
  return { id: satir.id, surumNo: satir.surum_no };
}

export async function onayNedeniEkle(db: Db, surumId: number, n: OnayNedenleri): Promise<void> {
  const t = n.tutar;
  await db.sorgu(
    `INSERT INTO siparisler_teklif_onay_nedeni (surum_id, indirim, tutar, sinir, sinir_para_birimi, kur, sinir_kuru, kur_gunu) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [surumId, n.indirim, t?.tutar ?? null, t?.sinir ?? null, t?.paraBirimi ?? null, t?.kur ?? null, t?.sinirKuru ?? null, t?.kurGunu ?? null],
  );
}

// Son sürüm onay ister (iskonto, indirim ya da tutar) ve onaysızsa onay bekler (291 a, 4935).
export interface SonSurumOnayi { iskonto_orani: string; onayli: boolean; neden_var: boolean }
export async function sonSurumOnayi(db: Db, teklifId: number): Promise<SonSurumOnayi | null> {
  return db.tek<SonSurumOnayi>(
    `SELECT v.iskonto_orani, o.surum_id IS NOT NULL AS onayli, n.surum_id IS NOT NULL AS neden_var
       FROM siparisler_teklif_surumu v LEFT JOIN siparisler_teklif_iskonto_onayi o ON o.surum_id = v.id
       LEFT JOIN siparisler_teklif_onay_nedeni n ON n.surum_id = v.id
      WHERE v.teklif_id = $1 ORDER BY v.surum_no DESC LIMIT 1`, [teklifId],
  );
}

// 4576 a: kabulü geri alır; kabul sürümü ve sipariş bağı boşalır (durum kısıtları), gerekçe teklif notuna yazılır.
export function teklifKabulGeriAlYaz(
  db: Db, id: number, g: { hedef: TeklifDurumu; surum: number; kisiId: number; not: string },
): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE siparisler_teklif
        SET durum = $2, not_metni = $3, kabul_surumu = NULL, siparis_id = NULL, guncelleyen_id = $4, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $5 RETURNING id`,
    [id, g.hedef, g.not, g.kisiId, g.surum],
  );
}

export function teklifDurumYaz(
  db: Db, id: number,
  g: { hedef: TeklifDurumu; surum: number; kisiId: number; not: string | null; kabulSurumu: number | null; siparisId: number | null },
): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE siparisler_teklif
        SET durum = $2, not_metni = coalesce($3, not_metni), kabul_surumu = coalesce($4, kabul_surumu), siparis_id = coalesce($5, siparis_id),
            guncelleyen_id = $6, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $7 RETURNING id`,
    [id, g.hedef, g.not, g.kabulSurumu, g.siparisId, g.kisiId, g.surum],
  );
}

// Sürümün gerekçesi sürüm numarası belli olunca yazılır; başlığın sürümünü aynı işlemdeki durum yazması artırmıştır.
export async function teklifNotuYaz(db: Db, id: number, not: string): Promise<void> {
  await db.sorgu('UPDATE siparisler_teklif SET not_metni = $2 WHERE id = $1', [id, not]);
}

// Kart bağlama başlığın sürümünü de artırır: satırı değiştiren her yazma ana satırın sürümünü artırır.
export function teklifSurumuArtir(db: Db, id: number, surum: number, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    'UPDATE siparisler_teklif SET guncelleyen_id = $2, guncelleme = now(), surum = surum + 1 WHERE id = $1 AND surum = $3 RETURNING id',
    [id, kisiId, surum],
  );
}

// 3328: teklife özel form metni; yazma başlığın sürümünü artırır.
export async function teklifFormMetni(db: Db, id: number): Promise<unknown> {
  return (await db.tek<{ form_metni: unknown }>('SELECT form_metni FROM siparisler_teklif WHERE id = $1', [id]))?.form_metni ?? null;
}
export function teklifFormMetniYaz(db: Db, id: number, metin: TeklifFormuMetni | null, surum: number, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE siparisler_teklif SET form_metni = $2::jsonb, guncelleyen_id = $3, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $4 RETURNING id`,
    [id, metin === null ? null : JSON.stringify(metin), kisiId, surum],
  );
}

// ---- 3419 a: teklif silme ve arşiv ----

export async function teklifSurumSayisi(db: Db, id: number): Promise<number> {
  return (await db.tek<{ sayi: number }>('SELECT count(*)::int AS sayi FROM siparisler_teklif_surumu WHERE teklif_id = $1', [id]))?.sayi ?? 0;
}

export async function teklifSilinecekleri(db: Db, id: number): Promise<{ kalem: number; taslak: number }> {
  const s = await db.tek<{ kalem: number; taslak: number }>(
    `SELECT (SELECT count(*) FROM siparisler_teklif_satiri WHERE teklif_id = $1)::int AS kalem,
            (SELECT count(*) FROM siparisler_teklif_plan_taslagi WHERE teklif_id = $1)::int AS taslak`, [id],
  );
  return s ?? { kalem: 0, taslak: 0 };
}

// Sürümü olmayan teklifin bağlı satırları yalnız talep kalemleri ve deneme taslaklarıdır (sürüm, fiyat ve Logo sırası sürüme bağlıdır).
// Bağlı satırlar ayrı silinir: teklif silinemezse ret yalnız gerçekten engelleyen kayıtları sayar (4632 a).
export async function teklifBagliSatirlariniSil(db: Db, id: number): Promise<void> {
  await db.sorgu('DELETE FROM siparisler_teklif_plan_taslagi WHERE teklif_id = $1', [id]);
  await db.sorgu('DELETE FROM siparisler_teklif_satiri WHERE teklif_id = $1', [id]);
}

export async function teklifSil(db: Db, id: number): Promise<boolean> {
  return (await db.tek('DELETE FROM siparisler_teklif WHERE id = $1 RETURNING id', [id])) !== null;
}

export function teklifArsivle(
  db: Db, id: number, g: { surum: number; kisiId: number; neden: TeklifArsivNedeni; not: string | null },
): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE siparisler_teklif SET arsiv_an = now(), arsivleyen_id = $3, arsiv_nedeni = $4, arsiv_notu = $5,
            guncelleyen_id = $3, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $2 RETURNING id`,
    [id, g.surum, g.kisiId, g.neden, g.not],
  );
}

export function teklifArsivdenCikar(db: Db, id: number, surum: number, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE siparisler_teklif SET arsiv_an = NULL, arsivleyen_id = NULL, arsiv_nedeni = NULL, arsiv_notu = NULL,
            guncelleyen_id = $3, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $2 RETURNING id`,
    [id, surum, kisiId],
  );
}

// ---- Teklif plan taslağı (44, 49) ----

// Gün veritabanının saatinden gelir; geçerlilik karşılaştırmasıyla aynı saat.
export async function bugun(db: Db): Promise<string> {
  const s = await db.tek<{ gun: string }>('SELECT current_date::text AS gun');
  if (s === null) throw new Error('Gün okunamadı');
  return s.gun;
}

const YER_TUTAR = "tur = 'satis' AND durum IN ('aktif', 'onay-bekliyor')";

export interface PlanTaslagiYazimi {
  teklifId: number;
  surumId: number | null;
  tur: 'deneme' | 'satis';
  durum: 'aktif' | 'onay-bekliyor';
  planSurumu: string | null;
  gecerlilik: string | null;
  istenenTermin: string | null;
  yerlesim: TerminYerlesimi;
  baslangic: string | null;
  planTermini: string | null;
  termin: string | null;
  karOrani: string;
  maliyetToplami: string | null;
  kalemler: unknown[];
  kayanlar: unknown[];
  kilitler: unknown[];
  onayGerekli: boolean;
}

export async function planTaslagiEkle(db: Db, t: PlanTaslagiYazimi, kisiId: number): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO siparisler_teklif_plan_taslagi (teklif_id, surum_id, tur, durum, plan_surumu, gecerlilik, istenen_termin, plan_termini, termin,
            kar_orani, maliyet_toplami, kalemler, kayanlar, kilitler, onay_gerekli, olusturan_id, yerlesim, baslangic)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::jsonb, $14::jsonb, $15, $16, $17, $18) RETURNING id`,
    [t.teklifId, t.surumId, t.tur, t.durum, t.planSurumu, t.gecerlilik, t.istenenTermin, t.planTermini, t.termin, t.karOrani, t.maliyetToplami,
      JSON.stringify(t.kalemler), JSON.stringify(t.kayanlar), JSON.stringify(t.kilitler), t.onayGerekli, kisiId, t.yerlesim, t.baslangic],
  );
  if (satir === null) throw new Error('Plan taslağı eklenemedi');
  return satir.id;
}

export interface YerTutanTaslak {
  id: number; durum: 'aktif' | 'onay-bekliyor'; istenen_termin: string | null; yerlesim: TerminYerlesimi | null; baslangic: string | null; termin: string | null;
  gecerli: boolean;
}

// Teklifin planda yer tutan satış taslağı; çağıran teklifi kilitlemiştir. Geçerliliği geçmişse gecerli false (yeri kalkmıştır).
export function yerTutanTaslak(db: Db, teklifId: number): Promise<YerTutanTaslak | null> {
  return db.tek<YerTutanTaslak>(
    `SELECT id, durum, istenen_termin, yerlesim, baslangic, termin, gecerlilik >= current_date AS gecerli
       FROM siparisler_teklif_plan_taslagi WHERE teklif_id = $1 AND ${YER_TUTAR}`, [teklifId],
  );
}

// Teklifin son satış taslağındaki kâr oranı; kârı görmeyen yeni sürüm verdiğinde bu korunur (3401-1 a).
export async function sonSatisKarOrani(db: Db, teklifId: number): Promise<string | null> {
  const r = await db.tek<{ kar_orani: string }>(
    "SELECT kar_orani FROM siparisler_teklif_plan_taslagi WHERE teklif_id = $1 AND tur = 'satis' ORDER BY id DESC LIMIT 1", [teklifId],
  );
  return r?.kar_orani ?? null;
}

// Yerine yenisi gelen ya da teklifi biten satış taslağı kalkar; geçerliliği zaten geçmişse "süresi doldu" olarak kalır.
export async function yerTutaniKaldir(db: Db, teklifId: number): Promise<void> {
  await db.sorgu(
    `UPDATE siparisler_teklif_plan_taslagi SET durum = CASE WHEN gecerlilik < current_date THEN 'suresi-doldu' ELSE 'kalkti' END
      WHERE teklif_id = $1 AND ${YER_TUTAR}`, [teklifId],
  );
}

// Teklifin herhangi bir sürümü termin onayına düştü mü; onayın hangi sürümün olduğu yeni sürümle taşındığı için sürüm başına bilinmez.
export async function terminOnayaDustuMu(db: Db, teklifId: number): Promise<boolean> {
  return (await db.tek("SELECT 1 FROM siparisler_teklif_plan_taslagi WHERE teklif_id = $1 AND tur = 'satis' AND onay_gerekli LIMIT 1", [teklifId])) !== null;
}

// Yer değişmeden yeni sürüme taşınır: geçerlilik ve kâr yeni sürümündür.
export async function taslagiSurumeTasi(db: Db, id: number, surumId: number, gecerlilik: string, karOrani: string): Promise<void> {
  await db.sorgu('UPDATE siparisler_teklif_plan_taslagi SET surum_id = $2, gecerlilik = $3, kar_orani = $4 WHERE id = $1', [id, surumId, gecerlilik, karOrani]);
}

export function terminOnayiYaz(db: Db, teklifId: number, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE siparisler_teklif_plan_taslagi SET durum = 'aktif', onaylayan_id = $2, onay_ani = now()
      WHERE teklif_id = $1 AND tur = 'satis' AND durum = 'onay-bekliyor' RETURNING id`, [teklifId, kisiId],
  );
}

export interface PlanTaslagiSatiri {
  id: number;
  teklif_id: number;
  surum_no: number | null;
  tur: 'deneme' | 'satis';
  gorunum: 'deneme' | 'satis' | 'onay-bekliyor' | 'satis-deneme' | 'kalkti';
  plan_surumu: string | null;
  gecerlilik: string | null;
  istenen_termin: string | null;
  yerlesim: TerminYerlesimi | null;
  baslangic: string | null;
  plan_termini: string | null;
  termin: string | null;
  kar_orani: string;
  maliyet_toplami: string | null;
  kayan_sayisi: number;
  geciken_sayisi: number;
  onay_gerekli: boolean;
  onaylayan_id: number | null;
  onay_ani: string | null;
  olusturan_id: number;
  olusturma: string;
}

// 49: görünüm okuma anında çıkar; geçerliliği geçen satış taslağı plandan kalkmış satış denemesidir, zamanlanmış iş gerekmez.
const GORUNUM = `CASE WHEN t.tur = 'deneme' THEN 'deneme'
                      WHEN t.durum = 'kalkti' THEN 'kalkti'
                      WHEN t.durum = 'suresi-doldu' OR t.gecerlilik < current_date THEN 'satis-deneme'
                      WHEN t.durum = 'onay-bekliyor' THEN 'onay-bekliyor'
                      ELSE 'satis' END`;

export function planTaslaklari(db: Db, teklifId: number): Promise<PlanTaslagiSatiri[]> {
  return db.sorgu<PlanTaslagiSatiri>(
    `SELECT t.id, t.teklif_id, v.surum_no, t.tur, ${GORUNUM} AS gorunum, t.plan_surumu, t.gecerlilik, t.istenen_termin, t.yerlesim, t.baslangic, t.plan_termini,
            t.termin, t.kar_orani, t.maliyet_toplami, jsonb_array_length(t.kayanlar) AS kayan_sayisi,
            (SELECT count(*) FROM jsonb_array_elements(t.kayanlar) k WHERE (k->>'gecikir')::boolean)::int AS geciken_sayisi,
            t.onay_gerekli, t.onaylayan_id, ${zamanMetni('t.onay_ani')} AS onay_ani, t.olusturan_id, ${zamanMetni('t.olusturma')} AS olusturma
       FROM siparisler_teklif_plan_taslagi t LEFT JOIN siparisler_teklif_surumu v ON v.id = t.surum_id
      WHERE t.teklif_id = $1 ORDER BY t.id DESC`, [teklifId],
  );
}

export interface SatisKilidiSatiri {
  id: number;
  teklif_id: number;
  teklif_no: string;
  gecerlilik: string;
  termin: string | null;
  kalemler: { satirId: number; malzemeNo: number | null; adet: string }[];
  kilitler: { satirId: number; opId: string; tezgah: string; baslangic: string; bitis: string }[];
}

// Planda yer tutan satış taslakları: geçerliliği sürüyor, teklif açık (red ya da siparişe dönmüş teklifin taslağı zaten kalkmıştır).
export function satisKilitleri(db: Db): Promise<SatisKilidiSatiri[]> {
  return db.sorgu<SatisKilidiSatiri>(
    `SELECT t.id, t.teklif_id, k.no AS teklif_no, t.gecerlilik, t.termin,
            (SELECT coalesce(jsonb_agg(jsonb_build_object('satirId', e->'satirId', 'malzemeNo', e->'malzemeNo', 'adet', e->'adet')), '[]'::jsonb)
               FROM jsonb_array_elements(t.kalemler) e WHERE NOT (e->>'plansiz')::boolean) AS kalemler,
            t.kilitler
       FROM siparisler_teklif_plan_taslagi t JOIN siparisler_teklif k ON k.id = t.teklif_id
      WHERE t.tur = 'satis' AND t.durum IN ('aktif', 'onay-bekliyor') AND t.gecerlilik >= current_date
      ORDER BY t.id`,
  );
}

export interface AtolyeTaslagiSatiri {
  id: number;
  teklif_id: number;
  teklif_no: string;
  firma_id: number;
  para_birimi: string;
  gorunum: 'satis' | 'onay-bekliyor' | 'satis-deneme';
  kalemler: { tanim: string; adet: string }[];
  termin: string | null;
  gecerlilik: string | null;
  kar_orani: string;
  tutar: string | null;
  olusturan_id: number;
  olusturma: string;
}

// Atölyedeki satış taslakları: yer tutan ve onay bekleyenler, sonra son 30 günde süresi dolanlar. Yerine yenisi gelen (kalktı) gösterilmez.
// Tutar sürümün iskonto sonrası toplamıdır (SURUM_TUTARI); fiyatı eksik satır varsa null.
export function atolyeTaslaklari(db: Db): Promise<AtolyeTaslagiSatiri[]> {
  return db.sorgu<AtolyeTaslagiSatiri>(
    `SELECT t.id, t.teklif_id, k.no AS teklif_no, k.firma_id, k.para_birimi, ${GORUNUM} AS gorunum,
            (SELECT coalesce(jsonb_agg(jsonb_build_object('tanim', e->'tanim', 'adet', e->'adet') ORDER BY (e->>'sira')::int), '[]'::jsonb)
               FROM jsonb_array_elements(t.kalemler) e) AS kalemler,
            t.termin, t.gecerlilik, t.kar_orani,
            (SELECT CASE WHEN count(f.satir_id) = count(*) THEN ${SURUM_TUTARI}::text END
               FROM siparisler_teklif_satiri s LEFT JOIN siparisler_teklif_fiyati f ON f.satir_id = s.id AND f.surum_id = v.id
              WHERE s.teklif_id = t.teklif_id AND s.kalem_kumesi = v.kalem_kumesi) AS tutar,
            t.olusturan_id, ${zamanMetni('t.olusturma')} AS olusturma
       FROM siparisler_teklif_plan_taslagi t
       JOIN siparisler_teklif k ON k.id = t.teklif_id
       JOIN siparisler_teklif_surumu v ON v.id = t.surum_id
      WHERE t.tur = 'satis' AND t.durum <> 'kalkti' AND t.gecerlilik >= current_date - 30
      ORDER BY (t.durum IN ('aktif', 'onay-bekliyor') AND t.gecerlilik >= current_date) DESC, t.termin NULLS LAST, t.id`,
  );
}

// Ana sayfa özeti tek okumada: gün tesis saatine göre (Europe/Istanbul), istemciden alınmaz.
// Deneme işaretli sipariş (gizli) sayılmaz (3395 madde 2); teklif işaretlenmez.
export async function siparisOzetiSay(db: Db, yaklasanGun: number, ay: number, gizli: readonly number[]): Promise<{
  acikTeklif: number; yaklasanTermin: number; gecikenSiparis: number; aylik: { ay: string; sayi: number }[];
}> {
  const sayilar = await db.tek<{ acikTeklif: number; yaklasanTermin: number; gecikenSiparis: number }>(
    `WITH bugun AS (SELECT (now() AT TIME ZONE 'Europe/Istanbul')::date AS gun)
     SELECT (SELECT count(*) FROM siparisler_teklif WHERE durum NOT IN ('red', 'siparis') AND arsiv_an IS NULL)::int AS "acikTeklif",
            (SELECT count(*) FROM siparisler_siparis, bugun
              WHERE durum = 'onayli' AND termin >= bugun.gun AND termin < bugun.gun + $1::int AND NOT (id = ANY($2::int[])))::int AS "yaklasanTermin",
            (SELECT count(*) FROM siparisler_siparis, bugun WHERE durum = 'onayli' AND termin < bugun.gun AND NOT (id = ANY($2::int[])))::int AS "gecikenSiparis"`,
    [yaklasanGun, [...gizli]],
  );
  const aylik = await db.sorgu<{ ay: string; sayi: number }>(
    `WITH aylar AS (
       SELECT generate_series(date_trunc('month', (now() AT TIME ZONE 'Europe/Istanbul')::date) - make_interval(months => $1::int - 1),
                              date_trunc('month', (now() AT TIME ZONE 'Europe/Istanbul')::date), interval '1 month')::date AS bas
     )
     SELECT to_char(a.bas, 'YYYY-MM') AS ay, count(s.id)::int AS sayi
       FROM aylar a
       LEFT JOIN siparisler_siparis s ON s.durum IN ('onayli', 'kapandi') AND date_trunc('month', s.siparis_tarihi)::date = a.bas
                                     AND NOT (s.id = ANY($2::int[]))
      GROUP BY a.bas ORDER BY a.bas`,
    [ay, [...gizli]],
  );
  return { ...sayilar!, aylik };
}

// Yönetim panosu (kart 1773): onaylı siparişler termine kalan güne göre; aralığa bölmek kuraldadır.
export async function terminKalanlari(db: Db, gizli: readonly number[]): Promise<{ kalan: number; sayi: number }[]> {
  return db.sorgu<{ kalan: number; sayi: number }>(
    `WITH bugun AS (SELECT (now() AT TIME ZONE 'Europe/Istanbul')::date AS gun)
     SELECT (s.termin - bugun.gun)::int AS kalan, count(*)::int AS sayi
       FROM siparisler_siparis s, bugun
      WHERE s.durum = 'onayli' AND s.termin IS NOT NULL AND NOT (s.id = ANY($1::int[]))
      GROUP BY 1`,
    [[...gizli]],
  );
}

// ---- Logo gönderim sırası (H10, soru 238). Aynı iş ikinci kez eklenmez.

export async function logoTeklifSirasinaEkle(db: Db, teklifId: number, surumNo: number | null): Promise<void> {
  await db.sorgu(
    // 4422: Logo'dan alınmış teklifin CORE'da verilen yeni sürümü Logo'ya ikinci teklif olarak gitmez (Logo'daki kayıt elle güncellenir).
    `INSERT INTO siparisler_logo_gonderim (tur, teklif_id, surum_no, durum)
     SELECT 'teklif', $1, coalesce($2::smallint, max(surum_no)),
            CASE WHEN EXISTS (SELECT FROM siparisler_logo_gonderim a WHERE a.tur = 'teklif' AND a.teklif_id = $1 AND a.logodan_alindi)
                 THEN 'gonderilmeyecek' ELSE 'bekliyor' END
       FROM siparisler_teklif_surumu WHERE teklif_id = $1
     ON CONFLICT ON CONSTRAINT siparisler_logo_gonderim_tek DO NOTHING`,
    [teklifId, surumNo],
  );
}

export async function logoSiparisSirasinaEkle(db: Db, teklifId: number, surumNo: number, siparisId: number): Promise<void> {
  await db.sorgu(
    `INSERT INTO siparisler_logo_gonderim (tur, teklif_id, surum_no, siparis_id) VALUES ('siparis', $1, $2, $3)
     ON CONFLICT ON CONSTRAINT siparisler_logo_gonderim_tek DO NOTHING`,
    [teklifId, surumNo, siparisId],
  );
}

export interface LogoTeklifSirasi {
  id: number; teklif_id: number; no: string; surum_no: number; tarih: string; gecerlilik: string | null; para_birimi: string; firma_id: number;
  iskonto_orani: string; termin_tarihi: string | null; aciklama: string | null; proje_id: number | null; proje_bekleme: Date | null;
}

// Bekleyen satır hatalıların önüne geçer: kalıcı reddedilen satırlar sınırı doldurup yeni teklifi bekletmez.
export function logoyaGidecekTeklifSiralari(db: Db, sinir: number): Promise<LogoTeklifSirasi[]> {
  return db.sorgu<LogoTeklifSirasi>(
    `SELECT g.id, g.teklif_id, t.no, g.surum_no, (v.olusturma AT TIME ZONE 'Europe/Istanbul')::date::text AS tarih, v.gecerlilik::text AS gecerlilik,
            t.para_birimi, t.firma_id, v.iskonto_orani, v.termin_tarihi::text AS termin_tarihi, v.aciklama, t.proje_id,
            g.logo_proje_bekleme AS proje_bekleme
       FROM siparisler_logo_gonderim g
       JOIN siparisler_teklif t ON t.id = g.teklif_id
       JOIN siparisler_teklif_surumu v ON v.teklif_id = g.teklif_id AND v.surum_no = g.surum_no
      WHERE g.tur = 'teklif' AND g.durum IN ('bekliyor', 'hata') AND t.arsiv_an IS NULL ORDER BY g.durum = 'hata', g.id LIMIT $1`,
    [sinir],
  );
}

// 4636 A: Logo'ya gitmiş teklif sürümleri, durumu Logo'ya yazılabilecek olanlar (siparişe dönmemiş; kabul, red, eski sürüm ya da daha önce
// durum yazılmış). Kilitle verilirse satırlar kilitlenir ve başka turun kilitlediği atlanır (Risk 4: iki tur aynı satırı göndermez).
export interface LogoTeklifDurumuSatiri {
  id: number; logo_kayit_no: string; no: string; surum_no: number; teklif_durumu: TeklifDurumu; kabul_surumu: number | null; son_surum: number;
  guncelleme: Date | null; ust_surum_zamani: Date | null; gonderilen: number | null; gonderiliyor: number | null; hata: string | null;
  son_istek: Date | null;
}
export function logoTeklifDurumuSatirlari(db: Db, kilitle: boolean): Promise<LogoTeklifDurumuSatiri[]> {
  return db.sorgu<LogoTeklifDurumuSatiri>(
    `SELECT g.id, g.logo_kayit_no, t.no, g.surum_no, t.durum AS teklif_durumu, t.kabul_surumu,
            (SELECT max(v.surum_no) FROM siparisler_teklif_surumu v WHERE v.teklif_id = g.teklif_id)::int AS son_surum,
            COALESCE(t.guncelleme, t.olusturma) AS guncelleme,
            (SELECT min(v.olusturma) FROM siparisler_teklif_surumu v WHERE v.teklif_id = g.teklif_id AND v.surum_no > g.surum_no) AS ust_surum_zamani,
            g.logo_durumu_gonderilen AS gonderilen, g.logo_durumu_gonderiliyor AS gonderiliyor, g.logo_durumu_hata AS hata,
            g.logo_durumu_istek AS son_istek
       FROM siparisler_logo_gonderim g
       JOIN siparisler_teklif t ON t.id = g.teklif_id
      WHERE g.tur = 'teklif' AND g.durum = 'gonderildi' AND t.durum <> 'siparis'
        AND (t.durum IN ('kabul', 'red') OR g.logo_durumu_gonderilen IS NOT NULL OR g.logo_durumu_gonderiliyor IS NOT NULL
             OR EXISTS (SELECT 1 FROM siparisler_teklif_surumu v WHERE v.teklif_id = g.teklif_id AND v.surum_no > g.surum_no))
      ORDER BY g.id${kilitle ? ' FOR UPDATE OF g SKIP LOCKED' : ''}`,
  );
}

export async function logoTeklifDurumuIstegi(db: Db, id: number, simdi: Date): Promise<void> {
  await db.sorgu(`UPDATE siparisler_logo_gonderim SET logo_durumu_istek = $2 WHERE id = $1 AND tur = 'teklif'`, [id, simdi]);
}

export async function logoTeklifDurumuGonderiliyor(db: Db, id: number, deger: number, simdi: Date): Promise<void> {
  await db.sorgu(
    `UPDATE siparisler_logo_gonderim SET logo_durumu_gonderiliyor = $2, logo_durumu_zaman = $3 WHERE id = $1 AND tur = 'teklif'`, [id, deger, simdi]);
}

// Sonuç: başarıda gönderilen değer (o anki istenen değil, gönderilen; Risk 4) yazılır; retle gönderim boşalır ve neden kalır (sonraki tur
// yeniden dener); sonucu bilinmeyende gönderimdeki değer kalır (kendiliğinden yinelenmez).
export async function logoTeklifDurumuSonucuYaz(
  db: Db, id: number, s: { tur: 'basarili'; deger: number } | { tur: 'reddedildi' | 'bilinmiyor'; hata: string }, simdi: Date,
): Promise<void> {
  if (s.tur === 'basarili') {
    await db.sorgu(
      `UPDATE siparisler_logo_gonderim SET logo_durumu_gonderilen = $2, logo_durumu_gonderiliyor = NULL, logo_durumu_hata = NULL, logo_durumu_zaman = $3
        WHERE id = $1 AND tur = 'teklif'`, [id, s.deger, simdi]);
    return;
  }
  await db.sorgu(
    `UPDATE siparisler_logo_gonderim SET logo_durumu_gonderiliyor = CASE WHEN $2 THEN logo_durumu_gonderiliyor END, logo_durumu_hata = left($3, 2000), logo_durumu_zaman = $4
      WHERE id = $1 AND tur = 'teklif'`, [id, s.tur === 'bilinmiyor', s.hata, simdi]);
}

export interface LogoTeklifSatiri { satir_id: number; malzeme_no: number | null; miktar: string; birim: string | null; birim_fiyat: string; tanim: string }

export function logoTeklifSatirlari(db: Db, teklifId: number, surumNo: number): Promise<LogoTeklifSatiri[]> {
  return db.sorgu<LogoTeklifSatiri>(
    `SELECT r.id AS satir_id, r.malzeme_no, r.miktar, r.birim, f.birim_fiyat, r.tanim
       FROM siparisler_teklif_satiri r
       JOIN siparisler_teklif_surumu v ON v.teklif_id = r.teklif_id AND v.surum_no = $2
       JOIN siparisler_teklif_fiyati f ON f.surum_id = v.id AND f.satir_id = r.id
      WHERE r.teklif_id = $1 ORDER BY r.sira`,
    [teklifId, surumNo],
  );
}

export interface LogoSiparisSirasi {
  id: number; teklif_id: number; surum_no: number; siparis_id: number; no: string; tarih: string; teklif_kayit_no: string | null; teklif_refleri: Record<string, unknown> | null;
  teklif_durumu: 'gonderildi' | 'gonderilmeyecek'; firma_id: number; para_birimi: string; kdv_orani: string;
  musteri_siparis_no: string | null; aciklama: string | null;
}

// Sipariş onaylanınca ve teklifi Logo'da açıldıktan sonra gider; taslak sipariş düzenlenebilir ya da iptal edilebilir. 4153: teklifi
// Logo'ya gönderilmeyecek siparişin teklifi beklenmez (teklifsiz gider); teklifi henüz gitmemiş sipariş teklifini bekler.
export function logoyaGidecekSiparisSiralari(db: Db, sinir: number): Promise<LogoSiparisSirasi[]> {
  return db.sorgu<LogoSiparisSirasi>(
    `SELECT g.id, g.teklif_id, g.surum_no, g.siparis_id, s.no, s.siparis_tarihi::text AS tarih, t.logo_kayit_no AS teklif_kayit_no, t.satir_refleri AS teklif_refleri,
            t.durum AS teklif_durumu, s.firma_id, s.para_birimi, s.kdv_orani::text AS kdv_orani, s.musteri_siparis_no, s.aciklama
       FROM siparisler_logo_gonderim g
       JOIN siparisler_siparis s ON s.id = g.siparis_id
       JOIN siparisler_logo_gonderim t ON t.tur = 'teklif' AND t.teklif_id = g.teklif_id AND t.surum_no = g.surum_no
      WHERE g.tur = 'siparis' AND g.durum IN ('bekliyor', 'hata') AND t.durum IN ('gonderildi', 'gonderilmeyecek') AND s.durum IN ('onayli', 'kapandi')
      ORDER BY g.durum = 'hata', g.id LIMIT $1`,
    [sinir],
  );
}

export interface LogoSiparisSatiri {
  satir_id: number; miktar: string; termin: string | null; teklif_satir_id: number | null; aciklama: string | null; malzeme_no: number; birim_fiyat: string | null;
}

// Tekliften açılan siparişin satırı, kabul edilen sürümün kalemiyle aynı sırada ve aynı karttadır; sonradan değişen satır teklif satırına
// bağlanmaz. Yalnız o sürümün kümesine bakılır: teklifin başka kümesinde aynı sıra ve kart varsa sipariş satırı Logo'ya iki kez giderdi.
export function logoSiparisSatirlari(db: Db, siparisId: number, teklifId: number, surumNo: number): Promise<LogoSiparisSatiri[]> {
  return db.sorgu<LogoSiparisSatiri>(
    `SELECT s.id AS satir_id, s.miktar, s.termin::text AS termin, r.id AS teklif_satir_id, s.aciklama, s.malzeme_no, s.birim_fiyat::text AS birim_fiyat
       FROM siparisler_siparis_satiri s
       LEFT JOIN siparisler_teklif_surumu v ON v.teklif_id = $2 AND v.surum_no = $3
       LEFT JOIN siparisler_teklif_satiri r ON r.teklif_id = v.teklif_id AND r.kalem_kumesi = v.kalem_kumesi AND r.sira = s.sira AND r.malzeme_no = s.malzeme_no
      WHERE s.siparis_id = $1 ORDER BY s.sira`,
    [siparisId, teklifId, surumNo],
  );
}

// Başka bir Logo kaydıyla gönderilmiş satır yeniden yazılmaz.
export async function logoBasarisiYaz(db: Db, tur: 'teklif' | 'siparis', id: number, kayitNo: string, refler: Record<string, string>): Promise<boolean> {
  return (await db.sorgu<{ id: number }>(
    `UPDATE siparisler_logo_gonderim
        SET durum = 'gonderildi', logo_kayit_no = $3, satir_refleri = $4::jsonb, hata = NULL, gonderildi = now()
      WHERE id = $1 AND tur = $2 AND (logo_kayit_no IS NULL OR logo_kayit_no = $3)
      RETURNING id`,
    [id, tur, kayitNo, JSON.stringify(refler)],
  )).length > 0;
}

// 4635: Logo'daki halle karşılaştırılacak CORE tarafı. Taslak düzenlenince silinen kalemin eski satır bağı okunmaz.
export function siparisDurumlari(db: Db, idler: readonly number[]): Promise<{ id: number; durum: SiparisDurumu }[]> {
  return db.sorgu('SELECT id, durum FROM siparisler_siparis WHERE id = ANY($1::int[])', [idler]);
}
export function siparisinLogoSatirBaglari(db: Db, siparisId: number): Promise<{ satirId: number; ref: string }[]> {
  return db.sorgu(
    `SELECT s.id AS "satirId", r.value AS ref FROM siparisler_logo_gonderim g CROSS JOIN LATERAL jsonb_each_text(g.satir_refleri) r
       JOIN siparisler_siparis_satiri s ON s.id::text = r.key AND s.siparis_id = g.siparis_id
      WHERE g.tur = 'siparis' AND g.siparis_id = $1 AND g.durum = 'gonderildi'`, [siparisId]);
}
export function logodakiTeklifSurumleri(db: Db, teklifIdler: readonly number[]): Promise<{
  teklifId: number; kayitNo: string; surumNo: number; durum: TeklifDurumu; kabulSurumu: number | null; sonSurum: number;
}[]> {
  return db.sorgu(
    `SELECT g.teklif_id AS "teklifId", g.logo_kayit_no AS "kayitNo", g.surum_no AS "surumNo", t.durum, t.kabul_surumu AS "kabulSurumu",
            (SELECT max(v.surum_no) FROM siparisler_teklif_surumu v WHERE v.teklif_id = g.teklif_id)::int AS "sonSurum"
       FROM siparisler_logo_gonderim g JOIN siparisler_teklif t ON t.id = g.teklif_id
      WHERE g.tur = 'teklif' AND g.durum = 'gonderildi' AND g.logo_kayit_no IS NOT NULL AND g.teklif_id = ANY($1::int[])`, [teklifIdler]);
}

// 4153: satış teklifi gönderimi kapalıyken bekleyen teklif sırası Logo'ya hiç gitmeyecek diye işaretlenir; işaret anahtar açılınca kalkmaz.
export async function teklifSiralariGonderilmeyecek(db: Db, idler: readonly number[]): Promise<void> {
  await db.sorgu(`UPDATE siparisler_logo_gonderim SET durum = 'gonderilmeyecek', hata = NULL
    WHERE tur = 'teklif' AND id = ANY($1::int[]) AND durum IN ('bekliyor', 'hata')`, [[...idler]]);
}

export async function logoHatasiYaz(db: Db, tur: 'teklif' | 'siparis', id: number, hata: string): Promise<void> {
  await db.sorgu(
    `UPDATE siparisler_logo_gonderim SET durum = 'hata', hata = left($3, 2000)
      WHERE id = $1 AND tur = $2 AND durum IN ('bekliyor', 'hata') AND hata IS DISTINCT FROM left($3, 2000)`,
    [id, tur, hata],
  );
}

// Sipariş sırasının bağlı olduğu teklif sürümünün sırası, teklifin numarası, sürümü ve sıradaki hata metni (kur yok, kart bekliyor gibi
// CORE'un kendi nedeni giden kutusuna değil sıraya yazılır). Siparişin birden çok sırası olsa en yenisi alınır.
// 4153: teklif sırası "gönderilmeyecek" ise sipariş teklifsiz gider; rozet siparişin kendi sırasındaki nedeni (anahtar kapalı, kur yok) gösterir.
export interface LogoSiparisTeklifSirasi {
  siparisId: number; teklifSiraId: number; teklifNo: string; teklifSurumNo: number; teklifHata: string | null; teklifGonderilmeyecek: boolean; teklifGonderildi: boolean; siparisHata: string | null;
}
export function logoSiparisTeklifSiralari(db: Db, siparisIdler: readonly number[]): Promise<LogoSiparisTeklifSirasi[]> {
  return db.sorgu<LogoSiparisTeklifSirasi>(
    `SELECT DISTINCT ON (g.siparis_id) g.siparis_id AS "siparisId", t.id AS "teklifSiraId", k.no AS "teklifNo", t.surum_no AS "teklifSurumNo",
            CASE WHEN t.durum = 'hata' THEN t.hata END AS "teklifHata", t.durum = 'gonderilmeyecek' AS "teklifGonderilmeyecek",
            t.durum = 'gonderildi' AS "teklifGonderildi",
            CASE WHEN g.durum = 'hata' THEN g.hata END AS "siparisHata"
       FROM siparisler_logo_gonderim g
       JOIN siparisler_logo_gonderim t ON t.tur = 'teklif' AND t.teklif_id = g.teklif_id AND t.surum_no = g.surum_no
       JOIN siparisler_teklif k ON k.id = g.teklif_id
      WHERE g.tur = 'siparis' AND g.siparis_id = ANY($1::int[]) ORDER BY g.siparis_id, g.id DESC`,
    [[...siparisIdler]],
  );
}

// 3360-2 a: Logo'ya elle bağlanacak belgenin en yeni sırası (teklifte son sürüm, siparişte siparişin sırası). Sıra yoksa null.
// Tutar belgenin kendi tutarıdır (SURUM_TUTARI, SECIM); başka yuvarlama Logo kaydına haksız "Tutar farklı" dedirtirdi.
export interface LogoBaglamaSirasi {
  id: number; durum: 'bekliyor' | 'gonderildi' | 'hata' | 'gonderilmeyecek'; logo_kayit_no: string | null; no: string; surum_no: number | null; firma_id: number | null; tarih: string;
  para_birimi: string; kdv_haric: string; kdv_dahil: string | null; logodan_alindi: boolean;
}
export function logoBaglamaSirasi(db: Db, tur: 'teklif' | 'siparis', belgeId: number): Promise<LogoBaglamaSirasi | null> {
  return db.tek<LogoBaglamaSirasi>(
    tur === 'teklif'
      ? `SELECT g.id, g.durum, g.logo_kayit_no, t.no, g.surum_no, t.firma_id, g.logodan_alindi, (v.olusturma AT TIME ZONE 'Europe/Istanbul')::date::text AS tarih, t.para_birimi,
                x.toplam::text AS kdv_haric, (x.toplam + round(x.toplam * v.kdv_orani / 100, 2))::text AS kdv_dahil
           FROM siparisler_logo_gonderim g
           JOIN siparisler_teklif t ON t.id = g.teklif_id
           JOIN siparisler_teklif_surumu v ON v.teklif_id = g.teklif_id AND v.surum_no = g.surum_no
           CROSS JOIN LATERAL (SELECT coalesce(${SURUM_TUTARI}, 0)::numeric(20,2) AS toplam) x
          WHERE g.tur = 'teklif' AND g.teklif_id = $1 ORDER BY g.surum_no DESC, g.id DESC LIMIT 1`
      : `SELECT g.id, g.durum, g.logo_kayit_no, s.no, g.surum_no, s.firma_id, g.logodan_alindi, s.siparis_tarihi::text AS tarih, s.para_birimi,
                x.toplam::text AS kdv_haric, (x.toplam + round(x.toplam * s.kdv_orani / 100, 2))::text AS kdv_dahil
           FROM siparisler_logo_gonderim g
           JOIN siparisler_siparis s ON s.id = g.siparis_id
           CROSS JOIN LATERAL (SELECT coalesce(sum(round(r.miktar * r.birim_fiyat, 2)), 0)::numeric(20,2) AS toplam
                                 FROM siparisler_siparis_satiri r WHERE r.siparis_id = s.id) x
          WHERE g.tur = 'siparis' AND g.siparis_id = $1 ORDER BY g.id DESC LIMIT 1`,
    [belgeId],
  );
}

// 4174: Logo'dan alınan siparişin sırası; teklifsizdir ve Logo'ya hiç gitmez. Aynı Logo kaydı ikinci kez alınamaz (kısmi tekil dizin).
// 4428: tekillik Logo firma ve dönemiyle (bilinmiyorsa boş).
export function logodanAlinanSiraYaz(
  db: Db, siparisId: number, kayitNo: string, refler: Record<string, string>, yer: { firma: number; donem: number | null } | null,
): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `INSERT INTO siparisler_logo_gonderim (tur, siparis_id, durum, logo_kayit_no, satir_refleri, gonderildi, logodan_alindi, logo_firma, logo_donem)
     VALUES ('siparis', $1, 'gonderildi', $2, $3::jsonb, now(), true, $4, $5) RETURNING id`,
    [siparisId, kayitNo, JSON.stringify(refler), yer?.firma ?? null, yer?.donem ?? null],
  );
}

// 4763 S5: Logo kaydına bağlanabilecek siparişler: firmanın iptal ve arşiv dışındaki, Logo kaydı olmayan siparişleri, yeni tarih önce.
export function logoBagsizSiparisler(db: Db, firmaId: number): Promise<{ siparisId: number; no: string; tarih: string; aciklama: string | null }[]> {
  return db.sorgu(
    `SELECT s.id AS "siparisId", s.no, s.siparis_tarihi AS tarih, s.musteri_siparis_no AS aciklama FROM siparisler_siparis s
      WHERE s.firma_id = $1 AND s.durum <> 'iptal' AND s.arsiv_an IS NULL
        AND NOT EXISTS (SELECT 1 FROM siparisler_logo_gonderim g WHERE g.siparis_id = s.id AND g.durum = 'gonderildi')
      ORDER BY s.siparis_tarihi DESC, s.id DESC LIMIT 200`, [firmaId]);
}

// 4763: teklifte aynısı. Logo sırası olmayan teklifin (sürümü verilmemiş) bağlanacak kaydı yoktur.
export function logoBagsizTeklifler(db: Db, firmaId: number): Promise<{ siparisId: number; no: string; tarih: string; aciklama: string | null }[]> {
  return db.sorgu(
    `SELECT t.id AS "siparisId", t.no, (t.olusturma AT TIME ZONE 'Europe/Istanbul')::date::text AS tarih, t.baslik AS aciklama FROM siparisler_teklif t
      WHERE t.firma_id = $1 AND t.durum <> 'red' AND t.arsiv_an IS NULL AND EXISTS (SELECT 1 FROM siparisler_logo_gonderim g WHERE g.teklif_id = t.id)
        AND NOT EXISTS (SELECT 1 FROM siparisler_logo_gonderim g WHERE g.teklif_id = t.id AND g.durum = 'gonderildi')
      ORDER BY t.id DESC LIMIT 200`, [firmaId]);
}
export async function logodanAlinanTeklifSatirRefleri(db: Db, teklifId: number): Promise<string[]> {
  return (await db.sorgu<{ ref: string }>(
    `SELECT r.value AS ref FROM siparisler_logo_gonderim g CROSS JOIN LATERAL jsonb_each_text(g.satir_refleri) r
      WHERE g.tur = 'teklif' AND g.teklif_id = $1 AND g.logodan_alindi`, [teklifId])).map((x) => x.ref);
}

// 4763 S5: Logo'dan alınan taslağın boş terminleri dolar; dolu termine dokunulmaz. Siparişin kendi termini boşsa kalemlerin en erkeni olur
// (açılıştaki gibi). Döner: termini dolan kalemler.
export async function bosTerminleriDoldur(db: Db, id: number, terminler: ReadonlyMap<number, string>, kisiId: number): Promise<number[]> {
  const dolan = await db.sorgu<{ id: number }>(
    `UPDATE siparisler_siparis_satiri k SET termin = t.termin FROM unnest($2::int[], $3::date[]) AS t(id, termin)
      WHERE k.id = t.id AND k.siparis_id = $1 AND k.termin IS NULL RETURNING k.id`, [id, [...terminler.keys()], [...terminler.values()]]);
  if (dolan.length === 0) return [];
  await db.sorgu(
    `UPDATE siparisler_siparis SET termin = coalesce(termin, (SELECT min(termin) FROM siparisler_siparis_satiri WHERE siparis_id = $1)),
                                   surum = surum + 1, guncelleyen_id = $2, guncelleme = now() WHERE id = $1`, [id, kisiId]);
  return dolan.map((x) => x.id);
}

// 4763: Logo'dan alınan siparişin Logo satır bağları, satır kilitli (iki ekleme aynı Logo satırını iki kez yazamaz). Değerler Logo satır
// kayıtlarıdır; anahtardaki kalem kimliği taslak düzenlenince eskiyebilir.
export function logodanAlinanBaglar(db: Db, siparisId: number): Promise<{ id: number; satir_refleri: Record<string, string> } | null> {
  return db.tek<{ id: number; satir_refleri: Record<string, string> }>(
    `SELECT id, satir_refleri FROM siparisler_logo_gonderim WHERE tur = 'siparis' AND siparis_id = $1 AND logodan_alindi ORDER BY id LIMIT 1 FOR UPDATE`, [siparisId]);
}
export async function logodanAlinanBagEkle(db: Db, id: number, refler: Record<string, string>): Promise<void> {
  await db.sorgu('UPDATE siparisler_logo_gonderim SET satir_refleri = satir_refleri || $2::jsonb WHERE id = $1', [id, JSON.stringify(refler)]);
}

// 4422: Logo'dan alınan teklifin verilmiş sürümünün sırası "gönderildi, Logo'dan alındı" olur (sürüm verilirken açılan bekleyen sıranın yerine).
export function logodanAlinanTeklifSirasiYaz(
  db: Db, teklifId: number, surumNo: number, kayitNo: string, refler: Record<string, string>, yer: { firma: number; donem: number | null } | null,
): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `INSERT INTO siparisler_logo_gonderim (tur, teklif_id, surum_no, durum, logo_kayit_no, satir_refleri, gonderildi, logodan_alindi, logo_firma, logo_donem)
     VALUES ('teklif', $1, $2, 'gonderildi', $3, $4::jsonb, now(), true, $5, $6)
     ON CONFLICT ON CONSTRAINT siparisler_logo_gonderim_tek DO UPDATE
       SET durum = 'gonderildi', logo_kayit_no = EXCLUDED.logo_kayit_no, satir_refleri = EXCLUDED.satir_refleri, gonderildi = EXCLUDED.gonderildi,
           hata = NULL, logodan_alindi = true, logo_firma = EXCLUDED.logo_firma, logo_donem = EXCLUDED.logo_donem
       WHERE siparisler_logo_gonderim.durum <> 'gonderildi'
     RETURNING id`,
    [teklifId, surumNo, kayitNo, JSON.stringify(refler), yer?.firma ?? null, yer?.donem ?? null],
  );
}

// 4174: Logo'dan alınacak siparişin müşteri sipariş no'su o firmada CORE'da kullanılıyor mu (tekil dizin önceden söylenir).
export function musteriNoluSiparisler(db: Db, firmaIdler: readonly number[], nolar: readonly string[]): Promise<{ id: number; no: string; firmaId: number; musteriSiparisNo: string }[]> {
  return db.sorgu(
    `SELECT s.id, s.no, s.firma_id AS "firmaId", s.musteri_siparis_no AS "musteriSiparisNo"
       FROM siparisler_siparis s JOIN unnest($1::int[], $2::text[]) AS k(firma_id, no) ON s.firma_id = k.firma_id AND s.musteri_siparis_no = k.no`,
    [[...firmaIdler], [...nolar]],
  );
}

// Elle bağ kaldırılınca sıra yeniden bekler; Logo işi onu ilk kez gidecekmiş gibi gönderir.
export async function logoSirasiniGeriAl(db: Db, tur: 'teklif' | 'siparis', id: number): Promise<boolean> {
  return (await db.sorgu<{ id: number }>(
    `UPDATE siparisler_logo_gonderim SET durum = 'bekliyor', logo_kayit_no = NULL, satir_refleri = '{}'::jsonb, hata = NULL, gonderildi = NULL,
            logo_proje_kodu = NULL, logo_proje_bekleme = NULL, logo_proje_gonderiliyor = NULL, logo_proje_hata = NULL, logo_proje_istek = NULL, logo_proje_sonraki = NULL
      WHERE id = $1 AND tur = $2 AND durum = 'gonderildi' RETURNING id`,
    [id, tur],
  )).length > 0;
}

// Takvim (891, 1162 b): termini aralıkta olan, iptal edilmemiş siparişler.
export interface TakvimSiparisSatiri { id: number; no: string; durum: SiparisDurumu; firma_id: number; termin: string }
// 3478: onay bekleyen (taslak) sipariş; kademeli uyarı açılıştan sayar.
export function onayBekleyenSiparisler(db: Db): Promise<{ id: number; no: string; olusturma: Date; olusturan_id: number }[]> {
  return db.sorgu<{ id: number; no: string; olusturma: Date; olusturan_id: number }>(
    `SELECT id, no, olusturma, olusturan_id FROM siparisler_siparis WHERE durum = 'taslak' ORDER BY id`,
  );
}
// 3588: kademeli uyarı K2-K3 alıcısı siparişi açan kişidir.
export async function siparisAcanlari(db: Db, idler: readonly number[]): Promise<Map<number, number>> {
  if (idler.length === 0) return new Map();
  const l = await db.sorgu<{ id: number; olusturan_id: number }>('SELECT id, olusturan_id FROM siparisler_siparis WHERE id = ANY($1::int[])', [[...idler]]);
  return new Map(l.map((r) => [r.id, r.olusturan_id]));
}

export function takvimSiparisleri(db: Db, baslangic: string, bitis: string): Promise<TakvimSiparisSatiri[]> {
  return db.sorgu<TakvimSiparisSatiri>(
    `SELECT s.id, s.no, s.durum, s.firma_id, s.termin FROM siparisler_siparis s
      WHERE s.termin BETWEEN $1::date AND $2::date AND s.durum <> 'iptal'
      ORDER BY s.termin, s.id`,
    [baslangic, bitis],
  );
}

// Genel arama (1242): sütun ve sorgu aynı sadeleştirmeden geçer (Türkçe harf, dil ayarından bağımsız); desenler sadeleşmiş ve
// kaçırılmış gelir (#paylasilan/kayit-aramasi.ts). LIKE ifade indeksine düşer (göç 134000).
// Numarası ya da müşteri sipariş no'su tam tutan önce, sonra numarası sorguyla başlayan, sonra yeniden eskiye.
export interface SiparisAramaSatiri { id: number; no: string; durum: SiparisDurumu; firma_id: number; musteri_siparis_no: string | null }
export function siparisAra(db: Db, sade: string, icinde: string, bas: string, sinir: number, gizli: readonly number[]): Promise<SiparisAramaSatiri[]> {
  return db.sorgu<SiparisAramaSatiri>(
    `SELECT s.id, s.no, s.durum, s.firma_id, s.musteri_siparis_no FROM siparisler_siparis s
      WHERE (public.arama_sade(s.no) LIKE $2 OR public.arama_sade(s.musteri_siparis_no) LIKE $2) AND NOT (s.id = ANY($5::int[]))
      ORDER BY (public.arama_sade(s.no) = $1 OR public.arama_sade(s.musteri_siparis_no) = $1) IS TRUE DESC,
               (public.arama_sade(s.no) LIKE $3) DESC, s.id DESC
      LIMIT $4`,
    [sade, icinde, bas, sinir, [...gizli]],
  );
}

// Arşivdeki silinmiş malzeme kartlarının bu modüldeki izi (2114c); malzemeler kablolamadan okur.
export async function malzemeKartiIzleri(db: Db, kartlar: readonly MalzemeKartiAnahtari[]): Promise<MalzemeKartiIzi[]> {
  if (kartlar.length === 0) return [];
  return db.sorgu<MalzemeKartiIzi>(
    `WITH k AS (SELECT * FROM unnest($1::int[], $2::text[], $3::text[]) AS k(no, kod, kimlik))
     SELECT k.no, 'Sipariş satırı' AS kayit, 'kesin' AS tur, count(*)::int AS adet, min(t.id)::text AS ornek
       FROM k JOIN siparisler_siparis_satiri t ON t.malzeme_no = k.no GROUP BY k.no
      UNION ALL
     SELECT k.no, 'Teklif satırı' AS kayit, 'kesin' AS tur, count(*)::int AS adet, min(t.id)::text AS ornek
       FROM k JOIN siparisler_teklif_satiri t ON t.malzeme_no = k.no GROUP BY k.no
      UNION ALL
     SELECT k.no, 'Teklif plan taslağı (kalemler)' AS kayit, 'olasi' AS tur, count(*)::int AS adet, min(t.id)::text AS ornek
       FROM k JOIN siparisler_teklif_plan_taslagi t ON jsonb_path_exists(t.kalemler, $4::jsonpath, jsonb_build_object('no', k.no, 'kod', k.kod, 'kimlik', k.kimlik)) GROUP BY k.no
      UNION ALL
     SELECT k.no, 'Teklif plan taslağı (kayanlar)' AS kayit, 'olasi' AS tur, count(*)::int AS adet, min(t.id)::text AS ornek
       FROM k JOIN siparisler_teklif_plan_taslagi t ON jsonb_path_exists(t.kayanlar, $4::jsonpath, jsonb_build_object('no', k.no, 'kod', k.kod, 'kimlik', k.kimlik)) GROUP BY k.no
      UNION ALL
     SELECT k.no, 'Teklif plan taslağı (kilitler)' AS kayit, 'olasi' AS tur, count(*)::int AS adet, min(t.id)::text AS ornek
       FROM k JOIN siparisler_teklif_plan_taslagi t ON jsonb_path_exists(t.kilitler, $4::jsonpath, jsonb_build_object('no', k.no, 'kod', k.kod, 'kimlik', k.kimlik)) GROUP BY k.no
      UNION ALL
     SELECT k.no, 'Logo gönderim satırı' AS kayit, 'olasi' AS tur, count(*)::int AS adet, min(t.id)::text AS ornek
       FROM k JOIN siparisler_logo_gonderim t ON jsonb_path_exists(t.satir_refleri, $4::jsonpath, jsonb_build_object('no', k.no, 'kod', k.kod, 'kimlik', k.kimlik)) GROUP BY k.no`,
    [...malzemeKartiIzParametreleri(kartlar), MALZEME_KARTI_IZ_YOLU],
  );
}

// 4359: silinemeyen kartı kullanan satış siparişleri ve teklifler; sayı ve en yeni 3 kayıt (yalnız okuma).
export async function kartSiparisKullanimi(db: Db, kartNo: number): Promise<{ siparisAdet: number; siparisler: { id: number; no: string }[]; teklifAdet: number; teklifler: { id: number; no: string }[] }> {
  const r = await db.tek<{ siparisAdet: number; siparisler: { id: number; no: string }[]; teklifAdet: number; teklifler: { id: number; no: string }[] }>(
    `WITH s AS (SELECT DISTINCT siparis_id AS id FROM siparisler_siparis_satiri WHERE malzeme_no = $1),
          t AS (SELECT DISTINCT teklif_id AS id FROM siparisler_teklif_satiri WHERE malzeme_no = $1)
     SELECT (SELECT count(*)::int FROM s) AS "siparisAdet",
            COALESCE((SELECT json_agg(json_build_object('id', x.id, 'no', x.no) ORDER BY x.id DESC)
                        FROM (SELECT o.id, o.no FROM siparisler_siparis o JOIN s ON s.id = o.id ORDER BY o.id DESC LIMIT 3) x), '[]'::json) AS siparisler,
            (SELECT count(*)::int FROM t) AS "teklifAdet",
            COALESCE((SELECT json_agg(json_build_object('id', x.id, 'no', x.no) ORDER BY x.id DESC)
                        FROM (SELECT o.id, o.no FROM siparisler_teklif o JOIN t ON t.id = o.id ORDER BY o.id DESC LIMIT 3) x), '[]'::json) AS teklifler`,
    [kartNo],
  );
  return r ?? { siparisAdet: 0, siparisler: [], teklifAdet: 0, teklifler: [] };
}

// ---- Teklif formu (3245 d) ----
export interface TeklifFormuSablonSatiri { id: number; ad: string; dil: 'tr' | 'en'; tur: FormTuru; varsayilan: boolean; icerik: unknown; surum: number }
const SABLON_SUTUNLARI = 'id, ad, dil, tur, varsayilan, icerik, surum';

export function teklifFormuSablonlari(db: Db, tur: FormTuru): Promise<TeklifFormuSablonSatiri[]> {
  return db.sorgu<TeklifFormuSablonSatiri>(
    `SELECT ${SABLON_SUTUNLARI} FROM siparisler_teklif_formu_sablonu WHERE tur = $1 ORDER BY varsayilan DESC, ad, id`, [tur],
  );
}

export function teklifFormuSablonuGetir(db: Db, id: number): Promise<TeklifFormuSablonSatiri | null> {
  return db.tek<TeklifFormuSablonSatiri>(`SELECT ${SABLON_SUTUNLARI} FROM siparisler_teklif_formu_sablonu WHERE id = $1`, [id]);
}

export async function teklifFormuSablonuVarMi(db: Db, id: number): Promise<boolean> {
  return (await db.tek('SELECT 1 AS var FROM siparisler_teklif_formu_sablonu WHERE id = $1', [id])) !== null;
}

export function teklifFormuSablonuGuncelle(
  db: Db, id: number, a: { ad: string; dil: string; icerik: object }, surum: number, kisiId: number,
): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE siparisler_teklif_formu_sablonu SET ad = $3, dil = $4, icerik = $5::jsonb, guncelleyen_id = $6, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $2 RETURNING id`,
    [id, surum, a.ad, a.dil, JSON.stringify(a.icerik), kisiId],
  );
}

export async function teklifFormuSablonuEkle(db: Db, a: { ad: string; dil: string; tur: FormTuru; icerik: unknown }, kisiId: number): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO siparisler_teklif_formu_sablonu (ad, dil, tur, icerik, olusturan_id) VALUES ($1, $2, $3, $4::jsonb, $5) RETURNING id`,
    [a.ad, a.dil, a.tur, JSON.stringify(a.icerik), kisiId],
  );
  if (satir === null) throw new Error('Şablon eklenemedi');
  return satir.id;
}

// Eski varsayılan aynı komutta kalkar; tekil dizin ikisinin birlikte varsayılan kalmasını engeller.
export async function teklifFormuVarsayilanYap(db: Db, id: number, surum: number, kisiId: number): Promise<{ id: number } | null> {
  const satir = await db.tek<{ id: number; tur: FormTuru }>('SELECT id, tur FROM siparisler_teklif_formu_sablonu WHERE id = $1 AND surum = $2 FOR UPDATE', [id, surum]);
  if (satir === null) return null;
  // Varsayılan tür başına tektir: yalnız aynı türdeki eski varsayılan kalkar.
  await db.sorgu(
    `UPDATE siparisler_teklif_formu_sablonu SET varsayilan = false, guncelleyen_id = $2, guncelleme = now(), surum = surum + 1
      WHERE varsayilan AND tur = $3 AND id <> $1`,
    [id, kisiId, satir.tur],
  );
  return db.tek<{ id: number }>(
    `UPDATE siparisler_teklif_formu_sablonu SET varsayilan = true, guncelleyen_id = $2, guncelleme = now(), surum = surum + 1
      WHERE id = $1 RETURNING id`,
    [id, kisiId],
  );
}

export function teklifFormuSablonTuru(db: Db, id: number): Promise<{ tur: FormTuru } | null> {
  return db.tek<{ tur: FormTuru }>('SELECT tur FROM siparisler_teklif_formu_sablonu WHERE id = $1', [id]);
}

// ---- 4516 M2: siparişe özel form metni ----
export function siparisFormMetni(db: Db, id: number, kilitle = false): Promise<{ form_metni: unknown; durum: SiparisDurumu; surum: number } | null> {
  return db.tek<{ form_metni: unknown; durum: SiparisDurumu; surum: number }>(
    `SELECT form_metni, durum, surum FROM siparisler_siparis WHERE id = $1${kilitle ? ' FOR UPDATE' : ''}`, [id],
  );
}
export function siparisFormMetniYaz(db: Db, id: number, metin: TeklifFormuMetni | null, surum: number, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE siparisler_siparis SET form_metni = $2::jsonb, guncelleyen_id = $3, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $4 RETURNING id`,
    [id, metin === null ? null : JSON.stringify(metin), kisiId, surum],
  );
}

export function teklifFormuKurumu(db: Db): Promise<{ icerik: unknown; surum: number } | null> {
  return db.tek<{ icerik: unknown; surum: number }>('SELECT icerik, surum FROM siparisler_teklif_formu_kurum WHERE tek');
}

export function teklifFormuKurumGuncelle(db: Db, icerik: object, surum: number, kisiId: number): Promise<{ surum: number } | null> {
  return db.tek<{ surum: number }>(
    `UPDATE siparisler_teklif_formu_kurum SET icerik = $1::jsonb, guncelleyen_id = $3, guncelleme = now(), surum = surum + 1
      WHERE tek AND surum = $2 RETURNING surum`,
    [JSON.stringify(icerik), surum, kisiId],
  );
}

// Formun toplamları teklif föyündeki hesapla aynıdır (teklifSurumleri): iskontolu birim fiyat 4 ondalığa, satır tutarı 2 ondalığa
// yuvarlanır; KDV KDV hariç toplamdan, 2 ondalıkla. Sürüm yoksa satır dönmez.
export interface TeklifFormuToplamSatiri { ara_toplam: string; kdv_haric: string; kdv_tutari: string }
export function teklifFormuToplamlari(db: Db, teklifId: number, surumNo: number, kdvOrani: string): Promise<TeklifFormuToplamSatiri | null> {
  return db.tek<TeklifFormuToplamSatiri>(
    `SELECT t.ara_toplam::text, t.kdv_haric::text, round(t.kdv_haric * $3::numeric / 100, 2)::numeric(20,2)::text AS kdv_tutari
       FROM siparisler_teklif_surumu v
       CROSS JOIN LATERAL (
         SELECT coalesce(sum(round(f.birim_fiyat * r.miktar, 2)), 0)::numeric(20,2) AS ara_toplam,
                coalesce(sum(round(round(f.birim_fiyat * (100 - v.iskonto_orani) / 100, 4) * r.miktar, 2)), 0)::numeric(20,2) AS kdv_haric
           FROM siparisler_teklif_fiyati f JOIN siparisler_teklif_satiri r ON r.id = f.satir_id WHERE f.surum_id = v.id) t
      WHERE v.teklif_id = $1 AND v.surum_no = $2`,
    [teklifId, surumNo, kdvOrani],
  );
}

// Logo sırası (siparisler_logo_gonderim) ile belge kimliği arasında iki yönlü eşleme: Logo'nun giden kutusu sıra kimliğini tutar,
// ekran teklif ya da sipariş kimliğini bilir. Teklifte her verilen sürüm ayrı sıradır.
export function logoSiraEslemesi(
  db: Db, tur: 'teklif' | 'siparis', yon: 'belge' | 'sira', kimlikler: readonly number[],
): Promise<{ siraId: number; belgeId: number; durum: LogoBaglamaSirasi['durum'] }[]> {
  const belge = tur === 'teklif' ? 'teklif_id' : 'siparis_id';
  return db.sorgu<{ siraId: number; belgeId: number; durum: LogoBaglamaSirasi['durum'] }>(
    `SELECT id AS "siraId", ${belge} AS "belgeId", durum FROM siparisler_logo_gonderim
      WHERE tur = $1 AND ${yon === 'belge' ? belge : 'id'} = ANY($2::int[]) ORDER BY id`,
    [tur, kimlikler],
  );
}

// 4947: gönderim sırasının belgesi (izleme satırının numarası, firması ve günü). Sıra kimliği belge kimliği değildir; tutar okunmaz.
export function logoSiraBasliklari(
  db: Db, tur: 'teklif' | 'siparis', siraIdler: readonly number[],
): Promise<{ siraId: number; belgeId: number; no: string; surumNo: number | null; firmaId: number | null; tarih: string | null }[]> {
  return db.sorgu(
    tur === 'teklif'
      ? `SELECT g.id AS "siraId", t.id AS "belgeId", t.no, g.surum_no AS "surumNo", t.firma_id AS "firmaId",
                (v.olusturma AT TIME ZONE 'Europe/Istanbul')::date::text AS tarih
           FROM siparisler_logo_gonderim g
           JOIN siparisler_teklif t ON t.id = g.teklif_id
           LEFT JOIN siparisler_teklif_surumu v ON v.teklif_id = g.teklif_id AND v.surum_no = g.surum_no
          WHERE g.tur = 'teklif' AND g.id = ANY($1::int[])`
      : `SELECT g.id AS "siraId", s.id AS "belgeId", s.no, NULL::int AS "surumNo", s.firma_id AS "firmaId", s.siparis_tarihi::text AS tarih
           FROM siparisler_logo_gonderim g JOIN siparisler_siparis s ON s.id = g.siparis_id
          WHERE g.tur = 'siparis' AND g.id = ANY($1::int[])`,
    [siraIdler],
  );
}

// ---- 3427-4 a: onaylı siparişin sürümleri (SIP-40) ----

// Başlığın değişebilen alanları; firma, para birimi ve sipariş tarihi kural gereği aynıdır. Yalnız onaylı yazılır.
export function revizyonBasligiYaz(db: Db, id: number, a: BaslikAlanlari, surum: number, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE siparisler_siparis
        SET musteri_siparis_no = $2, termin = $3, kdv_orani = $4, odeme_kosulu = $5, aciklama = $6, gecikme_ceza_orani = $7,
            ceza_tavani_orani = $8, odeme_vadesi_gun = $9, guncelleyen_id = $10, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $11 AND durum = 'onayli' RETURNING id`,
    [id, a.musteriSiparisNo, a.termin, a.kdvOrani, a.odemeKosulu, a.aciklama, a.cezaOraniGun, a.cezaTavaniOrani, a.odemeVadesiGun, kisiId, surum],
  );
}

// Kalem yerinde kalır (emir ve parti bağı kimliğe bağlıdır); yalnız fiyat, termin ve açıklama yazılır.
// 3996 a: sipariş birimli kalemde girilen fiyat (birimFiyati) da yazılır; öteki kalemde null.
export async function revizyonKalemleriYaz(
  db: Db, siparisId: number,
  kalemler: readonly { id: number; miktar: string; birimMiktari: string | null; birimFiyat: string | null; birimFiyati: string | null; termin: string | null; aciklama: string | null }[],
): Promise<void> {
  if (kalemler.length === 0) return;
  await db.sorgu(
    `UPDATE siparisler_siparis_satiri r SET miktar = k.miktar, birim_miktari = k.birim_miktari, birim_fiyat = k.birim_fiyat, birim_fiyati = k.birim_fiyati, termin = k.termin, aciklama = k.aciklama
       FROM unnest($2::int[], $3::numeric[], $4::date[], $5::text[], $6::numeric[], $7::numeric[], $8::numeric[]) AS k (id, birim_fiyat, termin, aciklama, birim_fiyati, miktar, birim_miktari)
      WHERE r.id = k.id AND r.siparis_id = $1
        AND (r.miktar <> k.miktar OR r.birim_miktari IS DISTINCT FROM k.birim_miktari OR r.birim_fiyat IS DISTINCT FROM k.birim_fiyat OR r.birim_fiyati IS DISTINCT FROM k.birim_fiyati
             OR r.termin IS DISTINCT FROM k.termin OR r.aciklama IS DISTINCT FROM k.aciklama)`,
    [siparisId, kalemler.map((k) => k.id), kalemler.map((k) => k.birimFiyat), kalemler.map((k) => k.termin), kalemler.map((k) => k.aciklama),
     kalemler.map((k) => k.birimFiyati), kalemler.map((k) => k.miktar), kalemler.map((k) => k.birimMiktari)],
  );
}

// 4895: partinin yalnız adedi değişir; kimlik, tür ve rota kalır (emir partiye kimlikle bağlıdır).
export async function partiAdetleriYaz(db: Db, partiler: readonly { id: number; adet: string }[]): Promise<void> {
  if (partiler.length === 0) return;
  await db.sorgu(
    `UPDATE siparisler_siparis_satiri_parti p SET adet = y.adet FROM unnest($1::int[], $2::numeric[]) AS y (id, adet) WHERE p.id = y.id AND p.adet <> y.adet`,
    [partiler.map((p) => p.id), partiler.map((p) => p.adet)],
  );
}

// 4895: teslim satırının yalnız adedi değişir; termin ve kimlik kalır (parti emri satıra kimlikle bağlıdır).
export async function takvimAdetleriYaz(db: Db, takvim: readonly { id: number; adet: string }[]): Promise<void> {
  if (takvim.length === 0) return;
  await db.sorgu(
    `UPDATE siparisler_teslim_takvimi t SET adet = y.adet FROM unnest($1::int[], $2::numeric[]) AS y (id, adet) WHERE t.id = y.id AND t.adet <> y.adet`,
    [takvim.map((t) => t.id), takvim.map((t) => t.adet)],
  );
}

export interface RevizyonSatiri {
  rev_no: number; gerekce: string; kisi_id: number; an: string; degisiklikler: unknown; logo_gitmisti: boolean; kaynak_surum_no: number | null;
}

export function revizyonlar(db: Db, siparisId: number): Promise<RevizyonSatiri[]> {
  return db.sorgu<RevizyonSatiri>(
    `SELECT rev_no, gerekce, kisi_id, ${zamanMetni('an')} AS an, degisiklikler, logo_gitmisti, kaynak_surum_no
       FROM siparisler_siparis_revizyonu WHERE siparis_id = $1 ORDER BY rev_no DESC`,
    [siparisId],
  );
}

// 3637: siparişin şu an hangi teklif sürümünün fiyatlarında olduğu. Son sürüm teklif sürümünden geldiyse onun no'su; elle açılmışsa null
// (sipariş artık o sürümle birebir değil). Sürüm hiç açılmadıysa siparişin açıldığı kabul sürümü (Logo sırası kaydı); eski kayıtta null.
export async function siparistekiTeklifSurumu(db: Db, siparisId: number): Promise<number | null> {
  const s = await db.tek<{ surum_no: number | null }>(
    `SELECT CASE WHEN r.rev_no IS NULL THEN l.surum_no ELSE r.kaynak_surum_no END AS surum_no
       FROM (SELECT 1) x
       LEFT JOIN LATERAL (SELECT rev_no, kaynak_surum_no FROM siparisler_siparis_revizyonu WHERE siparis_id = $1 ORDER BY rev_no DESC LIMIT 1) r ON true
       LEFT JOIN LATERAL (SELECT surum_no FROM siparisler_logo_gonderim WHERE tur = 'siparis' AND siparis_id = $1 LIMIT 1) l ON true`,
    [siparisId],
  );
  return s?.surum_no ?? null;
}

// Sürüm numarası sipariş satırı kilitliyken verilir (servis kilitle ile); tekillik kısıtı yine de çakışmayı yakalar.
export async function revizyonEkle(
  db: Db, g: { siparisId: number; gerekce: string; kisiId: number; onceki: unknown; degisiklikler: unknown; kaynakSurumNo?: number | null },
): Promise<{ rev_no: number; logo_gitmisti: boolean }> {
  const satir = await db.tek<{ rev_no: number; logo_gitmisti: boolean }>(
    `INSERT INTO siparisler_siparis_revizyonu (siparis_id, rev_no, gerekce, kisi_id, onceki, degisiklikler, logo_gitmisti, kaynak_surum_no)
     SELECT $1, coalesce((SELECT max(rev_no) FROM siparisler_siparis_revizyonu WHERE siparis_id = $1), 0) + 1, $2, $3, $4::jsonb, $5::jsonb,
            EXISTS (SELECT 1 FROM siparisler_logo_gonderim WHERE siparis_id = $1 AND durum = 'gonderildi'), $6::smallint
     RETURNING rev_no, logo_gitmisti`,
    [g.siparisId, g.gerekce, g.kisiId, JSON.stringify(g.onceki), JSON.stringify(g.degisiklikler), g.kaynakSurumNo ?? null],
  );
  if (satir === null) throw new Error('Sipariş sürümü eklenemedi');
  return satir;
}

// ---- 3455-3 toplu yükleme.

// SIP-08 ile aynı koşul: iptal edilmemiş siparişte (firma, müşteri sipariş no) tekildir.
export async function varOlanMusteriNolari(db: Db, ciftler: readonly { firmaId: number; no: string }[]): Promise<Set<string>> {
  if (ciftler.length === 0) return new Set();
  const r = await db.sorgu<{ firma_id: number; musteri_siparis_no: string }>(
    `SELECT s.firma_id, s.musteri_siparis_no FROM siparisler_siparis s
       JOIN unnest($1::int[], $2::text[]) AS c(firma_id, no) ON c.firma_id = s.firma_id AND c.no = s.musteri_siparis_no
      WHERE s.durum <> 'iptal'`,
    [ciftler.map((c) => c.firmaId), ciftler.map((c) => c.no)],
  );
  return new Set(r.map((x) => `${String(x.firma_id)}|${x.musteri_siparis_no}`));
}

export async function topluYuklemeEkle(db: Db, y: { yukleyenId: number; dosyaAdi: string; siparisSayisi: number; satirSayisi: number }): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    'INSERT INTO siparisler_toplu_yukleme (yukleyen_id, dosya_adi, siparis_sayisi, satir_sayisi) VALUES ($1, $2, $3, $4) RETURNING id',
    [y.yukleyenId, y.dosyaAdi, y.siparisSayisi, y.satirSayisi],
  );
  if (satir === null) throw new Error('Toplu yükleme yazılamadı.');
  return satir.id;
}

// Yeni açılmış taslak siparişe yükleme bağı ve Logo işareti; sürüm değişmez (açılışın parçasıdır).
export function topluIsaretle(db: Db, id: number, yuklemeId: number, logoBaglanacak: boolean): Promise<unknown> {
  return db.sorgu('UPDATE siparisler_siparis SET toplu_yukleme_id = $2, logo_baglanacak = $3 WHERE id = $1 AND durum = \'taslak\'', [id, yuklemeId, logoBaglanacak]);
}

// ---- Satış RFQ (3829) ----

export interface RfqSatiri {
  id: number; no: string; musteri_rfq_no: string | null; durum: RfqDurumu; firma_id: number; firma_kodu: string | null; konu: string; ilgili_kisi: string | null;
  istenen_tarih: string | null; son_tarih: string | null; para_birimi: string; aciklama: string | null; iptal_nedeni: string | null;
  onceki_durum: RfqDurumu | null; bekleme_notu: string | null; karar: 'go' | 'no-go' | null; karar_nedeni: NoGoNedeni | null;
  karar_aciklamasi: string | null; karar_veren_id: number | null; karar_zamani: string | null; yeniden_gerekcesi: string | null;
  kalem_sayisi: number; teklif_id: number | null; teklif_no: string | null; olusturan_id: number; olusturma: string; guncelleyen_id: number | null; guncelleme: string | null; surum: number;
}

const RFQ_SECIMI = `SELECT r.id, r.no, r.musteri_rfq_no, r.durum, r.firma_id, r.firma_kodu, r.konu, r.ilgili_kisi, r.istenen_tarih, r.son_tarih, r.para_birimi, r.aciklama,
                           r.iptal_nedeni, r.onceki_durum, r.bekleme_notu, r.karar, r.karar_nedeni, r.karar_aciklamasi, r.karar_veren_id,
                           ${zamanMetni('r.karar_zamani')} AS karar_zamani, r.yeniden_gerekcesi, (SELECT count(*) FROM siparisler_rfq_kalemi k WHERE k.rfq_id = r.id)::int AS kalem_sayisi,
                           t.id AS teklif_id, t.no AS teklif_no, r.olusturan_id, ${zamanMetni('r.olusturma')} AS olusturma,
                           r.guncelleyen_id, ${zamanMetni('r.guncelleme')} AS guncelleme, r.surum
                      FROM siparisler_rfq r LEFT JOIN siparisler_teklif t ON t.rfq_id = r.id`;

export type RfqSiralamasi = NonNullable<RfqListesiSuzgeci['sirala']>;
export const RFQ_SIRALAMASI: SiralamaTanimi<RfqSiralamasi> = {
  sutunlar: {
    no: { sql: 'r.no', tur: 'metin' }, durum: durumSirasi('r.durum', RFQ_DURUMLARI), firma: adSirasi('firma_sirasi'),
    musteriRfqNo: { sql: 'r.musteri_rfq_no', tur: 'metin', bosOlabilir: true }, son: { sql: 'r.son_tarih', tur: 'zaman', bosOlabilir: true },
    kalem: { sql: '(SELECT count(*) FROM siparisler_rfq_kalemi sk WHERE sk.rfq_id = r.id)', tur: 'sayi' }, olusturma: 'r.olusturma',
  },
  ikincil: 'r.id',
  varsayilan: { sutun: 'r.olusturma', yon: 'azalan' },
};

const RFQ_KOSULU = `WHERE ($1::text IS NULL OR r.no ILIKE $1 OR r.musteri_rfq_no ILIKE $1 OR r.konu ILIKE $1) AND ($2::text IS NULL OR r.durum = $2)`;
export interface RfqSuzgeci { kalip: string | null; durum: RfqDurumu | null }

export async function rfqSay(db: Db, s: RfqSuzgeci): Promise<number> {
  const satir = await db.tek<{ toplam: number }>(`SELECT count(*)::int AS toplam FROM siparisler_rfq r ${RFQ_KOSULU}`, [s.kalip, s.durum]);
  return satir?.toplam ?? 0;
}

export function rfqSatirlari(db: Db, s: RfqSuzgeci, siralama: SiralamaIstegi<RfqSiralamasi>, b: SiralamaBaglami, dilim: Dilim): Promise<RfqSatiri[]> {
  return db.sorgu<RfqSatiri>(
    `${RFQ_SECIMI} ${adSirasiBirlesimi('firma_sirasi', 5, 'r.firma_id')} ${RFQ_KOSULU} ORDER BY ${siralamaSql(RFQ_SIRALAMASI, siralama)} LIMIT $3 OFFSET $4`,
    [s.kalip, s.durum, dilim.sinir, dilim.atla, [...b.firmaSirasi]],
  );
}

// 3902-4: firma adı musteri-tedarikci'nin tablosundadır; eşleşen firma kimlikleri onun disari.ts'inden gelir.
export interface RfqAramaSatiri { id: number; no: string; musteri_rfq_no: string | null; konu: string; firma_id: number; durum: RfqDurumu }
export function rfqAramaSatirlari(db: Db, s: { kalip: string | null; firmaIdler: number[]; sinir: number }): Promise<RfqAramaSatiri[]> {
  return db.sorgu<RfqAramaSatiri>(
    `SELECT r.id, r.no, r.musteri_rfq_no, r.konu, r.firma_id, r.durum
       FROM siparisler_rfq r
      WHERE $1::text IS NULL OR r.no ILIKE $1 OR r.musteri_rfq_no ILIKE $1 OR r.konu ILIKE $1 OR r.firma_id = ANY($2::int[])
      ORDER BY r.olusturma DESC, r.id DESC
      LIMIT $3`,
    [s.kalip, s.firmaIdler, s.sinir],
  );
}

export function rfqGetir(db: Db, id: number): Promise<RfqSatiri | null> {
  return db.tek<RfqSatiri>(`${RFQ_SECIMI} WHERE r.id = $1`, [id]);
}

export async function rfqNoVarMi(db: Db, no: string): Promise<boolean> {
  return (await db.tek('SELECT 1 AS var FROM siparisler_rfq WHERE no = $1', [no])) !== null;
}

export async function rfqVarMi(db: Db, id: number): Promise<boolean> {
  return (await db.tek('SELECT 1 AS var FROM siparisler_rfq WHERE id = $1', [id])) !== null;
}

export function rfqKilitle(db: Db, id: number): Promise<{ durum: RfqDurumu; firma_id: number; surum: number } | null> {
  return db.tek<{ durum: RfqDurumu; firma_id: number; surum: number }>('SELECT durum, firma_id, surum FROM siparisler_rfq WHERE id = $1 FOR UPDATE', [id]);
}

export interface RfqAlanlari {
  firmaId: number; firmaKodu?: string | null; musteriRfqNo: string; konu: string; ilgiliKisi: string | null; istenenTarih: string | null; sonTarih: string | null;
  paraBirimi: string; aciklama: string | null;
}

export async function rfqEkle(db: Db, no: string, a: RfqAlanlari, kisiId: number): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO siparisler_rfq (no, firma_id, firma_kodu, konu, ilgili_kisi, istenen_tarih, son_tarih, para_birimi, aciklama, olusturan_id, musteri_rfq_no)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
    [no, a.firmaId, a.firmaKodu ?? null, a.konu, a.ilgiliKisi, a.istenenTarih, a.sonTarih, a.paraBirimi, a.aciklama, kisiId, a.musteriRfqNo],
  );
  if (satir === null) throw new Error('RFQ eklenemedi');
  return satir.id;
}

export function rfqGuncelle(db: Db, id: number, a: RfqAlanlari, surum: number, kisiId: number, durumlar: readonly RfqDurumu[]): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE siparisler_rfq
        SET firma_id = $2, konu = $3, ilgili_kisi = $4, istenen_tarih = $5, son_tarih = $6, para_birimi = $7, aciklama = $8,
            guncelleyen_id = $9, guncelleme = now(), surum = surum + 1, musteri_rfq_no = $11
      WHERE id = $1 AND surum = $10 AND durum = ANY($12::text[]) RETURNING id`,
    [id, a.firmaId, a.konu, a.ilgiliKisi, a.istenenTarih, a.sonTarih, a.paraBirimi, a.aciklama, kisiId, surum, a.musteriRfqNo, durumlar],
  );
}

export function rfqIptalEt(db: Db, id: number, neden: string, surum: number, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE siparisler_rfq SET onceki_durum = CASE WHEN durum = 'beklemede' THEN onceki_durum ELSE durum END,
            bekleme_notu = NULL, durum = 'iptal', iptal_nedeni = $2, guncelleyen_id = $3, guncelleme = now(),
            surum = surum + 1
      WHERE id = $1 AND surum = $4 AND durum NOT IN ('iptal', 'no-go', 'teklife-dondu') RETURNING id`,
    [id, neden, kisiId, surum],
  );
}

export interface RfqKalemSatiri {
  id: number; sira: number; malzeme_no: number | null; tanim: string; miktar: string; birim: string | null;
  yillik_adet: string | null; parti_miktari: string | null;
  yapilabilirlik: 'yapilabilir' | 'sartli' | 'yapilamaz' | null; degerlendirme_notu: string | null;
}

export function rfqKalemleri(db: Db, rfqId: number): Promise<RfqKalemSatiri[]> {
  return db.sorgu<RfqKalemSatiri>(
    `SELECT id, sira, malzeme_no, tanim, miktar, birim, yillik_adet, parti_miktari, yapilabilirlik, degerlendirme_notu
       FROM siparisler_rfq_kalemi WHERE rfq_id = $1 ORDER BY sira`,
    [rfqId],
  );
}

// ---- RFQ dilim 3: durum geçişleri, değerlendirme, karar ----
// Her geçiş beklenen durumu ve sürümü koşul yapar: arada değişen RFQ satır döndürmez, servis 409 ya da 404 verir.

export function rfqDurumYaz(
  db: Db, id: number, g: { beklenen: readonly RfqDurumu[]; yeni: RfqDurumu; surum: number; kisiId: number },
): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE siparisler_rfq SET durum = $2, guncelleyen_id = $3, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $4 AND durum = ANY($5::text[]) RETURNING id`,
    [id, g.yeni, g.kisiId, g.surum, g.beklenen],
  );
}

// 3829 dilim 4a: teklif GO'dan açılınca RFQ'ya bağlanır; bağlı teklifte ikinci bağ yazılmaz (siparisler_teklif_rfq_tek arka kilittir).
export async function teklifRfqBagla(db: Db, teklifId: number, rfqId: number): Promise<boolean> {
  return (await db.tek('UPDATE siparisler_teklif SET rfq_id = $2 WHERE id = $1 AND rfq_id IS NULL RETURNING id', [teklifId, rfqId])) !== null;
}

// Sürümsüz teklif silinince ona dönmüş RFQ GO'ya geri döner (yeniden teklif hazırlanabilir); teklif silinmeden önce çağrılır.
export async function rfqTeklifSilinince(db: Db, teklifId: number, kisiId: number): Promise<number | null> {
  const satir = await db.tek<{ id: number }>(
    `UPDATE siparisler_rfq r SET durum = 'go', guncelleyen_id = $2, guncelleme = now(), surum = r.surum + 1
       FROM siparisler_teklif t
      WHERE t.id = $1 AND t.rfq_id = r.id AND r.durum = 'teklife-dondu' RETURNING r.id`,
    [teklifId, kisiId],
  );
  return satir?.id ?? null;
}

export function rfqBeklet(db: Db, id: number, not: string, surum: number, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE siparisler_rfq SET onceki_durum = durum, durum = 'beklemede', bekleme_notu = $2, guncelleyen_id = $3, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $4 AND durum IN ('degerlendirmede', 'karar-bekliyor') RETURNING id`,
    [id, not, kisiId, surum],
  );
}

export function rfqDevamEt(db: Db, id: number, surum: number, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE siparisler_rfq SET durum = onceki_durum, onceki_durum = NULL, bekleme_notu = NULL, guncelleyen_id = $2, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $3 AND durum = 'beklemede' RETURNING id`,
    [id, kisiId, surum],
  );
}

export function rfqKararYaz(
  db: Db, id: number, k: { karar: 'go' | 'no-go'; neden: NoGoNedeni | null; aciklama: string | null }, surum: number, kisiId: number,
): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE siparisler_rfq SET durum = $2, karar = $2, karar_nedeni = $3, karar_aciklamasi = $4, karar_veren_id = $5, karar_zamani = now(),
            yeniden_gerekcesi = NULL, guncelleyen_id = $5, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $6 AND durum = 'karar-bekliyor' RETURNING id`,
    [id, k.karar, k.neden, k.aciklama, kisiId, surum],
  );
}

// NO-GO geri alınır: karar alanları boşalır (eski değer değişiklik defterinde kalır), gerekçe RFQ'da durur.
export function rfqYenidenDegerlendir(db: Db, id: number, gerekce: string, surum: number, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE siparisler_rfq SET durum = 'degerlendirmede', karar = NULL, karar_nedeni = NULL, karar_aciklamasi = NULL, karar_veren_id = NULL,
            karar_zamani = NULL, yeniden_gerekcesi = $2, guncelleyen_id = $3, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $4 AND durum = 'no-go' RETURNING id`,
    [id, gerekce, kisiId, surum],
  );
}

export interface RfqDegerlendirmeSatiri {
  geometri: BaslikDurumu | null; geometri_notu: string | null; tezgah: BaslikDurumu | null; tezgah_notu: string | null;
  malzeme: BaslikDurumu | null; malzeme_notu: string | null; fason: BaslikDurumu | null; fason_notu: string | null;
  kalite: BaslikDurumu | null; kalite_notu: string | null; takim: BaslikDurumu | null; takim_notu: string | null;
  cevrim_dk: string | null; hazirlik_dk: string | null; oneri: 'go' | 'sartli' | 'no-go' | null; acik_sorular: string | null;
  yazan_id: number; guncelleme: string;
}

export function rfqDegerlendirmesi(db: Db, rfqId: number): Promise<RfqDegerlendirmeSatiri | null> {
  return db.tek<RfqDegerlendirmeSatiri>(
    `SELECT geometri, geometri_notu, tezgah, tezgah_notu, malzeme, malzeme_notu, fason, fason_notu, kalite, kalite_notu, takim, takim_notu,
            cevrim_dk::text AS cevrim_dk, hazirlik_dk::text AS hazirlik_dk, oneri, acik_sorular, yazan_id, ${zamanMetni('guncelleme')} AS guncelleme
       FROM siparisler_rfq_degerlendirme WHERE rfq_id = $1`,
    [rfqId],
  );
}

export type RfqDegerlendirmeAlanlari = Omit<RfqDegerlendirmeSatiri, 'yazan_id' | 'guncelleme'>;

export async function rfqDegerlendirmeYaz(db: Db, rfqId: number, d: RfqDegerlendirmeAlanlari, kisiId: number): Promise<void> {
  await db.sorgu(
    `INSERT INTO siparisler_rfq_degerlendirme (rfq_id, geometri, geometri_notu, tezgah, tezgah_notu, malzeme, malzeme_notu, fason, fason_notu,
                                               kalite, kalite_notu, takim, takim_notu, cevrim_dk, hazirlik_dk, oneri, acik_sorular, yazan_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
     ON CONFLICT (rfq_id) DO UPDATE SET geometri = EXCLUDED.geometri, geometri_notu = EXCLUDED.geometri_notu, tezgah = EXCLUDED.tezgah,
       tezgah_notu = EXCLUDED.tezgah_notu, malzeme = EXCLUDED.malzeme, malzeme_notu = EXCLUDED.malzeme_notu, fason = EXCLUDED.fason,
       fason_notu = EXCLUDED.fason_notu, kalite = EXCLUDED.kalite, kalite_notu = EXCLUDED.kalite_notu, takim = EXCLUDED.takim,
       takim_notu = EXCLUDED.takim_notu, cevrim_dk = EXCLUDED.cevrim_dk, hazirlik_dk = EXCLUDED.hazirlik_dk, oneri = EXCLUDED.oneri,
       acik_sorular = EXCLUDED.acik_sorular, yazan_id = EXCLUDED.yazan_id, guncelleme = now()`,
    [rfqId, d.geometri, d.geometri_notu, d.tezgah, d.tezgah_notu, d.malzeme, d.malzeme_notu, d.fason, d.fason_notu, d.kalite, d.kalite_notu,
      d.takim, d.takim_notu, d.cevrim_dk, d.hazirlik_dk, d.oneri, d.acik_sorular, kisiId],
  );
}

// Kalemler yerinde güncellenir (Risk 2a N2): değerlendirme kalem kimliğine bağlıdır, sil-yeniden-yaz kimliği değiştirirdi.
// Başka RFQ'nun kalem kimliği satır güncellemez; servis sayıyı denetler.
export async function rfqKalemDegerlendirmeYaz(
  db: Db, rfqId: number, kalemler: readonly { id: number; yapilabilirlik: string | null; not: string | null }[],
): Promise<number> {
  if (kalemler.length === 0) return 0;
  const satirlar = await db.sorgu<{ id: number }>(
    `UPDATE siparisler_rfq_kalemi k SET yapilabilirlik = x.yapilabilirlik, degerlendirme_notu = x.notu
       FROM unnest($2::int[], $3::text[], $4::text[]) AS x (id, yapilabilirlik, notu)
      WHERE k.id = x.id AND k.rfq_id = $1 RETURNING k.id`,
    [rfqId, kalemler.map((k) => k.id), kalemler.map((k) => k.yapilabilirlik), kalemler.map((k) => k.not)],
  );
  return satirlar.length;
}

// Değerlendirme yazımı RFQ'nun sürümünü artırır: iki kişi aynı anda yazarsa ikincisi 409 alır.
// 4001-8: kimliği verilen kalem yerinde güncellenir (değerlendirmesi kalır), gönderilmeyen silinir, kimliksiz eklenir. Sıra tekilliği
// ertelenebilir kısıttır (göç 20261130150807): tek UPDATE içinde yer değiştiren iki kalem cümle sonunda denetlenir. Dönen sayı güncellenen kalemdir; çağıran gönderdiği kimlik
// sayısıyla karşılaştırır (başka RFQ'nun kalemi güncellenmez).
export async function rfqKalemleriniYaz(
  db: Db, rfqId: number,
  kalemler: readonly { id: number | null; malzemeNo: number | null; tanim: string; miktar: string; birim: string | null; yillikAdet: string | null; partiMiktari: string | null }[],
): Promise<number> {
  const kalan = kalemler.flatMap((k) => (k.id === null ? [] : [k.id]));
  await db.sorgu('DELETE FROM siparisler_rfq_kalemi WHERE rfq_id = $1 AND NOT (id = ANY($2::int[]))', [rfqId, kalan]);
  const sira = kalemler.map((_, i) => i + 1);
  const guncellenen = await db.sorgu<{ id: number }>(
    `UPDATE siparisler_rfq_kalemi r
        SET sira = k.sira, malzeme_no = k.malzeme_no, tanim = k.tanim, miktar = k.miktar, birim = k.birim, yillik_adet = k.yillik_adet,
            parti_miktari = k.parti_miktari
       FROM unnest($2::int[], $3::int[], $4::int[], $5::text[], $6::numeric[], $7::text[], $8::numeric[], $9::numeric[])
         AS k (id, sira, malzeme_no, tanim, miktar, birim, yillik_adet, parti_miktari)
      WHERE r.rfq_id = $1 AND r.id = k.id
      RETURNING r.id`,
    [rfqId, kalemler.map((k) => k.id), sira, kalemler.map((k) => k.malzemeNo), kalemler.map((k) => k.tanim), kalemler.map((k) => k.miktar), kalemler.map((k) => k.birim),
      kalemler.map((k) => k.yillikAdet), kalemler.map((k) => k.partiMiktari)],
  );
  const yeni = kalemler.flatMap((k, i) => (k.id === null ? [{ ...k, sira: i + 1 }] : []));
  await db.sorgu(
    `INSERT INTO siparisler_rfq_kalemi (rfq_id, sira, malzeme_no, tanim, miktar, birim, yillik_adet, parti_miktari)
     SELECT $1, k.sira, k.malzeme_no, k.tanim, k.miktar, k.birim, k.yillik_adet, k.parti_miktari
       FROM unnest($2::int[], $3::int[], $4::text[], $5::numeric[], $6::text[], $7::numeric[], $8::numeric[])
         AS k (sira, malzeme_no, tanim, miktar, birim, yillik_adet, parti_miktari)`,
    [rfqId, yeni.map((k) => k.sira), yeni.map((k) => k.malzemeNo), yeni.map((k) => k.tanim), yeni.map((k) => k.miktar), yeni.map((k) => k.birim),
      yeni.map((k) => k.yillikAdet), yeni.map((k) => k.partiMiktari)],
  );
  return guncellenen.length;
}

// ---- 3829 dilim 4b: RFQ belgelerinin etiketi ve teklif sürümünün dayandığı belgeler ----
export interface RfqBelgeEtiketi { dosya_id: number; tur: string; musteri_rev: string | null }

export function rfqBelgeEtiketleri(db: Db, rfqId: number): Promise<RfqBelgeEtiketi[]> {
  return db.sorgu<RfqBelgeEtiketi>('SELECT dosya_id, tur, musteri_rev FROM siparisler_rfq_belgesi WHERE rfq_id = $1', [rfqId]);
}

export async function rfqBelgeEtiketYaz(db: Db, rfqId: number, e: { dosyaId: number; tur: string; musteriRev: string | null }, kisiId: number): Promise<void> {
  await db.sorgu(
    `INSERT INTO siparisler_rfq_belgesi (rfq_id, dosya_id, tur, musteri_rev, yazan_id) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (rfq_id, dosya_id) DO UPDATE SET tur = EXCLUDED.tur, musteri_rev = EXCLUDED.musteri_rev, yazan_id = EXCLUDED.yazan_id, guncelleme = now()`,
    [rfqId, e.dosyaId, e.tur, e.musteriRev, kisiId],
  );
}

// RFQ'ya bağlı teklifin son verilen sürümü; teklif ya da sürüm yoksa null.
export function rfqSonTeklifSurumu(db: Db, rfqId: number): Promise<{ id: number; surum_no: number } | null> {
  return db.tek(
    `SELECT v.id, v.surum_no FROM siparisler_teklif t JOIN siparisler_teklif_surumu v ON v.teklif_id = t.id
      WHERE t.rfq_id = $1 ORDER BY t.id DESC, v.surum_no DESC LIMIT 1`,
    [rfqId],
  );
}

export interface TeklifSurumuBelgesiSatiri { surum_id: number; dosya_id: number; dosya_surumu: number; ad: string; tur: string; musteri_rev: string | null }

export function teklifSurumuBelgeleri(db: Db, surumIdleri: readonly number[]): Promise<TeklifSurumuBelgesiSatiri[]> {
  return db.sorgu<TeklifSurumuBelgesiSatiri>(
    `SELECT surum_id, dosya_id, dosya_surumu, ad, tur, musteri_rev FROM siparisler_teklif_surumu_belgesi
      WHERE surum_id = ANY($1::int[]) ORDER BY surum_id, ad, dosya_id`,
    [[...surumIdleri]],
  );
}

export async function teklifSurumuBelgeleriniYaz(
  db: Db, surumId: number, belgeler: readonly { dosyaId: number; dosyaSurumu: number; ad: string; tur: string; musteriRev: string | null }[],
): Promise<void> {
  if (belgeler.length === 0) return;
  await db.sorgu(
    `INSERT INTO siparisler_teklif_surumu_belgesi (surum_id, dosya_id, dosya_surumu, ad, tur, musteri_rev)
     SELECT $1, b.dosya_id, b.dosya_surumu, b.ad, b.tur, b.musteri_rev
       FROM unnest($2::int[], $3::int[], $4::text[], $5::text[], $6::text[]) AS b (dosya_id, dosya_surumu, ad, tur, musteri_rev)`,
    [surumId, belgeler.map((b) => b.dosyaId), belgeler.map((b) => b.dosyaSurumu), belgeler.map((b) => b.ad), belgeler.map((b) => b.tur), belgeler.map((b) => b.musteriRev)],
  );
}

// Teklifin verilmiş sürümlerinin kimliği ve numarası (dayandığı belgeler okunurken).
export function teklifSurumKimlikleri(db: Db, teklifId: number): Promise<{ id: number; surum_no: number }[]> {
  return db.sorgu('SELECT id, surum_no FROM siparisler_teklif_surumu WHERE teklif_id = $1 ORDER BY surum_no', [teklifId]);
}

// ---- 3902: RFQ form şablonları ve kayıtları ----
export interface RfqFormSablonSatiri { tur: RfqFormTuru; icerik: unknown; guncelleyen_id: number | null; guncelleme: string | null; surum: number }

export function rfqFormSablonlari(db: Db): Promise<RfqFormSablonSatiri[]> {
  return db.sorgu<RfqFormSablonSatiri>(
    `SELECT tur, icerik, guncelleyen_id, ${zamanMetni('guncelleme')} AS guncelleme, surum FROM siparisler_rfq_form_sablonu
      ORDER BY array_position(ARRAY['rfq', 'on-teknik', 'go-no-go'], tur)`,
  );
}

export function rfqFormSablonu(db: Db, tur: RfqFormTuru): Promise<RfqFormSablonSatiri | null> {
  return db.tek<RfqFormSablonSatiri>(
    `SELECT tur, icerik, guncelleyen_id, ${zamanMetni('guncelleme')} AS guncelleme, surum FROM siparisler_rfq_form_sablonu WHERE tur = $1`, [tur],
  );
}

export function rfqFormSablonuGuncelle(db: Db, tur: RfqFormTuru, icerik: unknown, surum: number, kisiId: number): Promise<{ tur: string } | null> {
  return db.tek<{ tur: string }>(
    `UPDATE siparisler_rfq_form_sablonu SET icerik = $2::jsonb, guncelleyen_id = $3, guncelleme = now(), surum = surum + 1
      WHERE tur = $1 AND surum = $4 RETURNING tur`,
    [tur, JSON.stringify(icerik), kisiId, surum],
  );
}

export async function rfqFormSablonuVarMi(db: Db, tur: RfqFormTuru): Promise<boolean> {
  return (await db.tek('SELECT 1 AS var FROM siparisler_rfq_form_sablonu WHERE tur = $1', [tur])) !== null;
}

export interface RfqFormKayitSatiri { id: number; tur: RfqFormTuru; sablon_surum: number; icerik: unknown; yazan_id: number; zaman: string }

// Her türün son kaydı RFQ'nun formudur.
export function rfqSonFormKayitlari(db: Db, rfqId: number): Promise<RfqFormKayitSatiri[]> {
  return db.sorgu<RfqFormKayitSatiri>(
    `SELECT DISTINCT ON (tur) id, tur, sablon_surum, icerik, yazan_id, ${zamanMetni('zaman')} AS zaman
       FROM siparisler_rfq_form_kaydi WHERE rfq_id = $1 ORDER BY tur, id DESC`,
    [rfqId],
  );
}

export async function rfqFormKaydiEkle(db: Db, k: { rfqId: number; tur: RfqFormTuru; sablonSurum: number; icerik: unknown; kisiId: number }): Promise<void> {
  await db.sorgu(
    'INSERT INTO siparisler_rfq_form_kaydi (rfq_id, tur, sablon_surum, icerik, yazan_id) VALUES ($1, $2, $3, $4::jsonb, $5)',
    [k.rfqId, k.tur, k.sablonSurum, JSON.stringify(k.icerik), k.kisiId],
  );
}

// Form kaydı RFQ'nun sürümünü artırır: aynı anda iki kişinin yazdığı form 409 alır. Durum kilit altında denetlenmiştir.
export function rfqSurumuDurumdaArtir(db: Db, id: number, durumlar: readonly RfqDurumu[], surum: number, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE siparisler_rfq SET guncelleyen_id = $2, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $3 AND durum = ANY($4::text[]) RETURNING id`,
    [id, kisiId, surum, durumlar],
  );
}


// ---- 3996 a: sipariş birimi tanımları ----

export interface SiparisBirimiSatiri { id: number; ad: string; katsayi: string; temel_birim: string; aktif: boolean; kalem_sayisi: number; surum: number }

// Kullanım sayısı sipariş ve teklif satırlarını sayar (4341, Risk r2): teklifteki katsayı kopyası tanımla aynı kalsın.
const BIRIM_SECIMI = `SELECT b.id, b.ad, b.katsayi::text AS katsayi, b.temel_birim, b.aktif, b.surum,
                             ((SELECT count(*)::int FROM siparisler_siparis_satiri r WHERE r.siparis_birimi_id = b.id)
                              + (SELECT count(*)::int FROM siparisler_teklif_satiri t WHERE t.siparis_birimi_id = b.id)) AS kalem_sayisi
                        FROM siparisler_siparis_birimi b`;

export function siparisBirimleri(db: Db): Promise<SiparisBirimiSatiri[]> {
  return db.sorgu<SiparisBirimiSatiri>(`${BIRIM_SECIMI} ORDER BY b.aktif DESC, lower(b.ad), b.id`);
}

// Tanımın açanı ve son düzenleyeni (5047).
export function siparisBirimiIzleri(db: Db): Promise<(KayitIziHam & { id: number })[]> {
  return db.sorgu(
    `SELECT id, olusturan_id AS "acanId", ${zamanMetni('olusturma')} AS acilis, guncelleyen_id AS "duzenleyenId", ${zamanMetni('guncelleme')} AS duzenleme FROM siparisler_siparis_birimi`);
}

export function siparisBirimiGetir(db: Db, id: number): Promise<SiparisBirimiSatiri | null> {
  return db.tek<SiparisBirimiSatiri>(`${BIRIM_SECIMI} WHERE b.id = $1`, [id]);
}

export function siparisBirimleriGetir(db: Db, idler: readonly number[]): Promise<SiparisBirimiSatiri[]> {
  if (idler.length === 0) return Promise.resolve([]);
  return db.sorgu<SiparisBirimiSatiri>(`${BIRIM_SECIMI} WHERE b.id = ANY($1::int[])`, [[...idler]]);
}

export async function siparisBirimiEkle(db: Db, a: { ad: string; katsayi: string; temelBirim: string }, kisiId: number): Promise<number> {
  const r = await db.tek<{ id: number }>(
    `INSERT INTO siparisler_siparis_birimi (ad, katsayi, temel_birim, olusturan_id) VALUES ($1, $2, $3, $4) RETURNING id`,
    [a.ad, a.katsayi, a.temelBirim, kisiId],
  );
  if (r === null) throw new Error('Sipariş birimi eklenemedi');
  return r.id;
}

export function siparisBirimiGuncelle(
  db: Db, id: number, a: { ad: string; katsayi: string; temelBirim: string; aktif: boolean }, surum: number, kisiId: number,
): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE siparisler_siparis_birimi
        SET ad = $2, katsayi = $3, temel_birim = $4, aktif = $5, guncelleyen_id = $6, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $7 RETURNING id`,
    [id, a.ad, a.katsayi, a.temelBirim, a.aktif, kisiId, surum],
  );
}

export async function siparisBirimiVarMi(db: Db, id: number): Promise<boolean> {
  return (await db.tek<{ id: number }>('SELECT id FROM siparisler_siparis_birimi WHERE id = $1', [id])) !== null;
}

// 4324 D1: teslim performansının kalemleri: onaylı ya da kapanmış siparişin, ölçü termini (takvim satırının termini; takvimsiz kalemde
// kalemin, yoksa siparişin termini) dönemde olan kalemleri. Takvim satırları kalemle gelir; dönem dışındaki satır servis süzer.
export interface PerformansKalemi {
  id: number; siparisId: number; siparisNo: string; firmaId: number; sira: number; malzemeNo: number; miktar: string; termin: string;
  takvim: { id: number; sira: number; adet: string; termin: string }[];
}
export function performansKalemleri(db: Db, g: { baslangic: string; bitis: string; firmaId: number | null }): Promise<PerformansKalemi[]> {
  return db.sorgu<PerformansKalemi>(
    `SELECT k.id, s.id AS "siparisId", s.no AS "siparisNo", s.firma_id AS "firmaId", k.sira, k.malzeme_no AS "malzemeNo", k.miktar::text AS miktar,
            to_char(COALESCE(k.termin, s.termin), 'YYYY-MM-DD') AS termin,
            COALESCE(json_agg(json_build_object('id', t.id, 'sira', t.sira, 'adet', t.adet::text, 'termin', to_char(t.termin, 'YYYY-MM-DD')) ORDER BY t.sira)
              FILTER (WHERE t.id IS NOT NULL), '[]') AS takvim
       FROM siparisler_siparis s JOIN siparisler_siparis_satiri k ON k.siparis_id = s.id
       LEFT JOIN siparisler_teslim_takvimi t ON t.satir_id = k.id
      WHERE s.durum IN ('onayli', 'kapandi') AND ($3::int IS NULL OR s.firma_id = $3)
      GROUP BY s.id, k.id
     HAVING (count(t.id) = 0 AND COALESCE(k.termin, s.termin) BETWEEN $1::date AND $2::date) OR bool_or(t.termin BETWEEN $1::date AND $2::date)
      ORDER BY s.no, k.sira`,
    [g.baslangic, g.bitis, g.firmaId],
  );
}


// 4324 D4: teslim satırının kök nedeni. Anahtar siparişin doğal anahtarıdır (sipariş, kalem sırası, takvim sırası; 0 = takvimsiz).
export interface KokNedenKaydi { siparisId: number; kalemSira: number; takvimSira: number; termin: string; kod: string; aciklama: string | null }
export function kokNedenleriOku(db: Db, siparisIdleri: readonly number[]): Promise<KokNedenKaydi[]> {
  if (siparisIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<KokNedenKaydi>(
    `SELECT siparis_id AS "siparisId", kalem_sira AS "kalemSira", takvim_sira AS "takvimSira", to_char(termin, 'YYYY-MM-DD') AS termin, kod, aciklama
       FROM siparisler_teslim_kok_neden WHERE siparis_id = ANY($1::int[])`,
    [[...new Set(siparisIdleri)]],
  );
}
// Cevaptaki satır anahtarı ('kalem:<satır>' ya da 'takvim:<takvim satırı>') ölçülen siparişin birimine çözülür; ölçülmeyen (taslak, iptal) ve takvimli kalemin kalem anahtarı (birimi takvim satırıdır) yok sayılır.
export interface PerformansBirimi { siparisId: number; kalemSira: number; takvimSira: number; termin: string | null }
export function performansBirimiBul(db: Db, tur: 'kalem' | 'takvim', id: number): Promise<PerformansBirimi | null> {
  return db.tek<PerformansBirimi>(
    tur === 'kalem'
      ? `SELECT s.id AS "siparisId", k.sira AS "kalemSira", 0 AS "takvimSira", to_char(COALESCE(k.termin, s.termin), 'YYYY-MM-DD') AS termin
           FROM siparisler_siparis_satiri k JOIN siparisler_siparis s ON s.id = k.siparis_id
          WHERE k.id = $1 AND s.durum IN ('onayli', 'kapandi')
            AND NOT EXISTS (SELECT 1 FROM siparisler_teslim_takvimi t WHERE t.satir_id = k.id)`
      : `SELECT s.id AS "siparisId", k.sira AS "kalemSira", t.sira AS "takvimSira", to_char(t.termin, 'YYYY-MM-DD') AS termin
           FROM siparisler_teslim_takvimi t JOIN siparisler_siparis_satiri k ON k.id = t.satir_id JOIN siparisler_siparis s ON s.id = k.siparis_id
          WHERE t.id = $1 AND s.durum IN ('onayli', 'kapandi')`,
    [id],
  );
}
export async function kokNedenYaz(db: Db, b: PerformansBirimi & { termin: string }, kod: string, aciklama: string | null, yazanId: number): Promise<void> {
  await db.sorgu(
    `INSERT INTO siparisler_teslim_kok_neden (siparis_id, kalem_sira, takvim_sira, termin, kod, aciklama, yazan_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (siparis_id, kalem_sira, takvim_sira)
     DO UPDATE SET termin = EXCLUDED.termin, kod = EXCLUDED.kod, aciklama = EXCLUDED.aciklama, yazan_id = EXCLUDED.yazan_id, zaman = now()`,
    [b.siparisId, b.kalemSira, b.takvimSira, b.termin, kod, aciklama, yazanId],
  );
}
export async function kokNedenSil(db: Db, b: PerformansBirimi): Promise<void> {
  await db.sorgu('DELETE FROM siparisler_teslim_kok_neden WHERE siparis_id = $1 AND kalem_sira = $2 AND takvim_sira = $3', [b.siparisId, b.kalemSira, b.takvimSira]);
}

// 4612 a: siparişin başlık projesi ve kalem projeleri (kalem kimliğiyle; emre bağlı kalem yazılmaz, çağıran ayırır).
export async function siparisProjeYaz(db: Db, id: number, projeId: number | null): Promise<void> {
  await db.sorgu('UPDATE siparisler_siparis SET proje_id = $2 WHERE id = $1 AND proje_id IS DISTINCT FROM $2', [id, projeId]);
}
export async function siparisKalemProjeleriniYaz(db: Db, siparisId: number, kalemler: readonly { satirId: number; projeId: number | null }[]): Promise<void> {
  if (kalemler.length === 0) return;
  await db.sorgu(
    `UPDATE siparisler_siparis_satiri k SET proje_id = x.proje_id
       FROM unnest($2::int[], $3::int[]) AS x (id, proje_id)
      WHERE k.id = x.id AND k.siparis_id = $1 AND k.proje_id IS DISTINCT FROM x.proje_id`,
    [siparisId, kalemler.map((k) => k.satirId), kalemler.map((k) => k.projeId)],
  );
}
// Projeye bağlı sipariş var mı (başlık ya da kalem); teklif projesi arşiv kararında okunur.
export async function projeyeBagliSiparisVarMi(db: Db, projeId: number): Promise<boolean> {
  return (await db.tek(
    `SELECT 1 AS var WHERE EXISTS (SELECT 1 FROM siparisler_siparis WHERE proje_id = $1)
        OR EXISTS (SELECT 1 FROM siparisler_siparis_satiri WHERE proje_id = $1)`, [projeId],
  )) !== null;
}

// 4612 a: siparişin başlık ve kalem projeleri (tekrarsız).
export async function siparisProjeIdleri(db: Db, siparisId: number): Promise<number[]> {
  const r = await db.sorgu<{ proje_id: number }>(
    `SELECT proje_id FROM siparisler_siparis WHERE id = $1 AND proje_id IS NOT NULL
     UNION SELECT proje_id FROM siparisler_siparis_satiri WHERE siparis_id = $1 AND proje_id IS NOT NULL ORDER BY 1`, [siparisId],
  );
  return r.map((x) => x.proje_id);
}

export type LogoSiraTuru = 'teklif' | 'siparis';
// 4636 B, 5126: teklif ya da sipariş sırasının projesi Logo'da yokken ilk bekleme anı (yoksa şimdi yazılır); dönen değer kalıcı ilk andır.
export async function logoProjeBeklemesi(db: Db, tur: LogoSiraTuru, id: number, simdi: Date): Promise<Date> {
  const r = await db.tek<{ b: Date }>(
    `UPDATE siparisler_logo_gonderim SET logo_proje_bekleme = COALESCE(logo_proje_bekleme, $2) WHERE id = $1 AND tur = $3 RETURNING logo_proje_bekleme AS b`,
    [id, simdi, tur]);
  return r?.b ?? simdi;
}

export async function logoProjeKoduYaz(db: Db, tur: LogoSiraTuru, id: number, kod: string | null): Promise<void> {
  await db.sorgu(`UPDATE siparisler_logo_gonderim SET logo_proje_kodu = $2 WHERE id = $1 AND tur = $3`, [id, kod, tur]);
}

export interface LogoProjeSatiri {
  id: number; logo_kayit_no: string; no: string; kod: string; bilinen: string | null; son_istek: Date | null; hata: string | null;
}
// Kodu yazılabilir satırlar, projesiyle. Teklif: Logo'ya gitmiş, siparişe dönmemiş, son sürüm (4636 B3). Sipariş (5126): CORE'un gönderdiği ve süren.
// Logo'daki projesi bilinmeyen sipariş (iki sütun da boş: bu kuraldan önce gitmiş) ve Logo'dan alınan sipariş gelmez: Logo'da açılmış ya da
// eski siparişe kendiliğinden yazılmaz. Kapanan sipariş her turda yeniden okunmaz.
const PROJE_BELGESI: Record<LogoSiraTuru, { tablolar: string; kosul: string }> = {
  teklif: {
    tablolar: 'siparisler_logo_gonderim g JOIN siparisler_teklif b ON b.id = g.teklif_id',
    kosul: `g.tur = 'teklif' AND b.durum <> 'siparis' AND b.proje_id IS NOT NULL
        AND g.surum_no = (SELECT max(v.surum_no) FROM siparisler_teklif_surumu v WHERE v.teklif_id = g.teklif_id)`,
  },
  siparis: {
    tablolar: 'siparisler_logo_gonderim g JOIN siparisler_siparis b ON b.id = g.siparis_id',
    kosul: `g.tur = 'siparis' AND b.durum NOT IN ('iptal', 'kapandi') AND NOT g.logodan_alindi
        AND (g.logo_proje_kodu IS NOT NULL OR g.logo_proje_bekleme IS NOT NULL)`,
  },
};
const GONDERIME_ACIK = `g.durum = 'gonderildi' AND g.logo_kayit_no ~ '^[1-9][0-9]*$' AND g.logo_proje_gonderiliyor IS NULL
        AND (g.logo_proje_sonraki IS NULL OR g.logo_proje_sonraki <= $1)`;

// 5147: sonucu bilinmeyen yazma (cevap gelmedi ya da sunucu istek sürerken kapandı), son isteği $1'den eski; hiç istek atılmamış satır da alınır.
const YENIDEN_DENENIR = `g.durum = 'gonderildi' AND g.logo_kayit_no ~ '^[1-9][0-9]*$' AND g.logo_proje_gonderiliyor IS NOT NULL
        AND (g.logo_proje_istek IS NULL OR g.logo_proje_istek <= $1)`;

// Kodu sorulacak projeler, tekrarsız. Başlığında projesi olmayan sipariş kendi numarasıyla gelir (projesini Projeler bilir).
export interface LogoProjeAdayi { projeId: number | null; siparisId: number | null }
export function logoProjeAdaylari(db: Db, tur: LogoSiraTuru, simdi: Date, yeniden = false): Promise<LogoProjeAdayi[]> {
  return db.sorgu<LogoProjeAdayi>(
    `SELECT DISTINCT b.proje_id AS "projeId", CASE WHEN b.proje_id IS NULL THEN b.id END AS "siparisId"
       FROM ${PROJE_BELGESI[tur].tablolar} WHERE ${PROJE_BELGESI[tur].kosul} AND ${yeniden ? YENIDEN_DENENIR : GONDERIME_ACIK}`, [simdi]);
}
// Yalnız Logo'daki kodu verilen koddan farklı satırlar kilitlenir; başka turun kilitlediği atlanır. Eşleme anahtarı proje, başlıkta proje
// yoksa eksi sipariş numarasıdır.
export function logoProjeYazilacaklar(
  db: Db, tur: LogoSiraTuru, simdi: Date, kodlar: readonly (LogoProjeAdayi & { kod: string })[], sinir: number,
): Promise<LogoProjeSatiri[]> {
  return db.sorgu<LogoProjeSatiri>(
    `SELECT g.id, g.logo_kayit_no, b.no, k.kod, g.logo_proje_kodu AS bilinen, g.logo_proje_istek AS son_istek, g.logo_proje_hata AS hata
       FROM ${PROJE_BELGESI[tur].tablolar}
       JOIN unnest($2::int[], $3::text[]) AS k (anahtar, kod) ON k.anahtar = COALESCE(b.proje_id, -b.id)
      WHERE ${PROJE_BELGESI[tur].kosul} AND ${GONDERIME_ACIK} AND g.logo_proje_kodu IS DISTINCT FROM k.kod
      ORDER BY g.id LIMIT $4 FOR UPDATE OF g SKIP LOCKED`,
    [simdi, kodlar.map((k) => k.projeId ?? -(k.siparisId ?? 0)), kodlar.map((k) => k.kod), sinir]);
}

// 5147: yeniden denenecek en eski satır. Gönderimde kalan kod sorulur: proje arada değiştiyse Logo'daki ilk kod "elle değişmiş" sanılmasın.
// Belgenin bugünkü projesi Logo'da açık değilse satır alınmaz; ulaşmamış eski kod yanlışlıkla kalmasın.
export function logoProjeYenidenDenenecek(db: Db, tur: LogoSiraTuru, esik: Date, projeler: readonly LogoProjeAdayi[]): Promise<LogoProjeSatiri | null> {
  return db.tek<LogoProjeSatiri>(
    `SELECT g.id, g.logo_kayit_no, b.no, g.logo_proje_gonderiliyor AS kod, g.logo_proje_kodu AS bilinen, g.logo_proje_istek AS son_istek, g.logo_proje_hata AS hata
       FROM ${PROJE_BELGESI[tur].tablolar}
      WHERE ${PROJE_BELGESI[tur].kosul} AND ${YENIDEN_DENENIR} AND COALESCE(b.proje_id, -b.id) = ANY($2::int[])
      ORDER BY g.logo_proje_istek NULLS FIRST, g.id LIMIT 1 FOR UPDATE OF g SKIP LOCKED`,
    [esik, projeler.map((k) => k.projeId ?? -(k.siparisId ?? 0))]);
}
// 5147: bu andan sonra cevabı kaybolan proje yazması var mı (yardımcı takılı olabilir).
export async function logoProjeCevapsizVarMi(db: Db, andan: Date): Promise<boolean> {
  return (await db.tek<{ var: boolean }>(
    'SELECT EXISTS (SELECT 1 FROM siparisler_logo_gonderim WHERE logo_proje_gonderiliyor IS NOT NULL AND logo_proje_hata IS NOT NULL AND logo_proje_istek > $1) AS var', [andan]))?.var === true;
}

// Rozet için: verilen belgelerin Logo'daki proje kodu ve son yazma denemesi (yazma turuyla aynı belgeler, bekleme süresine bakmadan).
export interface LogoProjeDurumu extends LogoProjeAdayi { belgeId: number; bilinen: string | null; gonderiliyor: string | null; hata: string | null; sonIstek: Date | null }
export function logoProjeDurumlari(db: Db, tur: LogoSiraTuru, belgeIdler: readonly number[]): Promise<LogoProjeDurumu[]> {
  return db.sorgu<LogoProjeDurumu>(
    `SELECT b.id AS "belgeId", b.proje_id AS "projeId", CASE WHEN b.proje_id IS NULL THEN b.id END AS "siparisId",
            g.logo_proje_kodu AS bilinen, g.logo_proje_gonderiliyor AS gonderiliyor, g.logo_proje_hata AS hata, g.logo_proje_istek AS "sonIstek"
       FROM ${PROJE_BELGESI[tur].tablolar} WHERE ${PROJE_BELGESI[tur].kosul} AND g.durum = 'gonderildi' AND b.id = ANY($1::int[]) ORDER BY g.id`, [belgeIdler]);
}

// Önceki denemenin nedeni silinir: gönderimdeki satırda neden yalnız cevabı kaybolan istekte durur. Zaman, sunucu kapanınca yarım kalan satırı ayırır.
export async function logoProjeGonderiliyor(db: Db, tur: LogoSiraTuru, id: number, kod: string, simdi: Date): Promise<void> {
  await db.sorgu(`UPDATE siparisler_logo_gonderim SET logo_proje_gonderiliyor = $2, logo_proje_hata = NULL, logo_proje_istek = $4 WHERE id = $1 AND tur = $3`, [id, kod, tur, simdi]);
}

export async function logoProjeIstegi(db: Db, tur: LogoSiraTuru, id: number, simdi: Date): Promise<void> {
  await db.sorgu(`UPDATE siparisler_logo_gonderim SET logo_proje_istek = $2 WHERE id = $1 AND tur = $3`, [id, simdi, tur]);
}

// Başarıda yardımcının geri okuduğu kod yazılır; ret ve beklemede gönderim boşalır, neden kalır (bekleme verilirse o ana kadar sorulmaz);
// sonucu bilinmeyende gönderimdeki kod kalır (5147: süresi dolunca aynı kod yeniden sorulur).
export async function logoProjeSonucuYaz(
  db: Db, tur: LogoSiraTuru, id: number,
  s: { tur: 'basarili'; kod: string } | { tur: 'reddedildi' | 'bilinmiyor'; hata: string } | { tur: 'bekle'; hata: string; sonraki: Date },
): Promise<void> {
  if (s.tur === 'basarili') {
    await db.sorgu(
      `UPDATE siparisler_logo_gonderim SET logo_proje_kodu = $2, logo_proje_gonderiliyor = NULL, logo_proje_hata = NULL, logo_proje_sonraki = NULL
        WHERE id = $1 AND tur = $3`, [id, s.kod, tur]);
    return;
  }
  await db.sorgu(
    `UPDATE siparisler_logo_gonderim SET logo_proje_gonderiliyor = CASE WHEN $2 THEN logo_proje_gonderiliyor END, logo_proje_hata = left($3, 2000),
            logo_proje_sonraki = $4
      WHERE id = $1 AND tur = $5`, [id, s.tur === 'bilinmiyor', s.hata, s.tur === 'bekle' ? s.sonraki : null, tur]);
}
