import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { KayitEtiketSatiri } from '#paylasilan/sozlesme/denetim.ts';
import type { YonetimBilgisi } from '#paylasilan/sozlesme/yonetim-belgesi.ts';
import type { SistemFormuAnahtari } from '#paylasilan/sistem-formlari.ts';
import type { YonetimBelgesiTuru, YonetimDosyaTuru } from '#paylasilan/sozlesme/yonetim-belgesi-sabitleri.ts';
import type { BelgeDurumu } from '#paylasilan/sozlesme/yonetim-belgesi-yukleme.ts';
import type { SurumDosyalari, SurumDurumu } from './kurallar.ts';

// Yönetim belgeleri kendi tablolarındadır; Çizim Merkezi'nin sorguları bu tablolara bakmaz, bu dosya da onunkilere.
export interface BelgeSatiri {
  id: number; numara: string; ad: string; tur: YonetimBelgesiTuru; bolumId: number; gizlilik: string | null; kisitli: boolean; gorenRoller: number[];
  gozdenGecirme: string | null; durum: BelgeDurumu; kaldirildi: string | null; kaldiranId: number | null; kaldirmaNedeni: string | null; surum: number;
  sistemFormu: SistemFormuAnahtari | null;
  yayinId: number | null; yayinOzet: string | null; yayinTur: YonetimDosyaTuru | null; yayinAsilTur: YonetimDosyaTuru | null; kagittan: boolean | null; yayinNumara: string | null; yayinAd: string | null; revNo: string | null; revTarihi: string | null; yayimlandi: string | null;
  acikId: number | null; acikDurum: 'taslak' | 'onay-bekliyor' | null; acikRevNo: string | null; acikRevTarihi: string | null; acikNeDegisti: string | null; acikGeriCevrildi: boolean | null; kodGeriCevrildi: boolean;
  acikOzet: string | null; acikTur: YonetimDosyaTuru | null; acikAsilTur: YonetimDosyaTuru | null;
}

const SADE_NUMARA = (ifade: string): string => `replace(public.arama_sade(${ifade}), ' ', '')`;
const BELGE = `
  SELECT b.id, b.numara, b.ad, b.tur, b.bolum_id AS "bolumId", b.gizlilik, b.kisitli, b.goren_roller AS "gorenRoller", b.gozden_gecirme::text AS "gozdenGecirme",
         CASE WHEN b.kaldirildi IS NOT NULL THEN 'kaldirildi' WHEN y.id IS NOT NULL THEN 'yayinda' ELSE 'taslak' END AS durum,
         ${zamanMetni('b.kaldirildi')} AS kaldirildi, b.kaldiran_id AS "kaldiranId", b.kaldirma_nedeni AS "kaldirmaNedeni", b.surum, b.sistem_formu AS "sistemFormu",
         y.ozet AS "yayinOzet", y.dosya_turu AS "yayinTur", y.asil_turu AS "yayinAsilTur", y.kagittan,
         t.ozet AS "acikOzet", t.dosya_turu AS "acikTur", t.asil_turu AS "acikAsilTur",
         y.id AS "yayinId", y.numara AS "yayinNumara", y.ad AS "yayinAd", y.rev_no AS "revNo", y.rev_tarihi::text AS "revTarihi", ${zamanMetni('y.yayimlandi')} AS yayimlandi,
         t.id AS "acikId", t.durum AS "acikDurum", t.rev_no AS "acikRevNo", t.rev_tarihi::text AS "acikRevTarihi", t.ne_degisti AS "acikNeDegisti", t.geri_cevrilmisti OR t.geri_neden IS NOT NULL AS "acikGeriCevrildi",
         g.id IS NOT NULL AS "kodGeriCevrildi"
    FROM belge_merkezi_yonetim_belgesi b
    LEFT JOIN belge_merkezi_yonetim_surumu y ON y.belge_id = b.id AND y.durum = 'yayinda'
    LEFT JOIN belge_merkezi_yonetim_surumu t ON t.belge_id = b.id AND t.durum IN ('taslak', 'onay-bekliyor')
    LEFT JOIN belge_merkezi_yonetim_geri_cevrilen_kod g ON ${SADE_NUMARA('g.numara')} = ${SADE_NUMARA('b.numara')}`;

export function belgeler(db: Db): Promise<BelgeSatiri[]> {
  return db.sorgu<BelgeSatiri>(`${BELGE} ORDER BY b.numara, b.id`);
}
export function belge(db: Db, id: number): Promise<BelgeSatiri | null> {
  return db.tek<BelgeSatiri>(`${BELGE} WHERE b.id = $1`, [id]);
}
// Yükleme tablosunun aynı dosyayı tanıması için belge başına bütün dosya özetleri.
export function belgeOzetleri(db: Db): Promise<{ belgeId: number; yayimlanmis: string[]; acik: string[] }[]> {
  return db.sorgu(
    `SELECT s.belge_id AS "belgeId", coalesce(array_agg(o.ozet) FILTER (WHERE s.durum IN ('yayinda', 'eski')), '{}') AS yayimlanmis,
            coalesce(array_agg(o.ozet) FILTER (WHERE s.durum NOT IN ('yayinda', 'eski')), '{}') AS acik
       FROM belge_merkezi_yonetim_surumu s CROSS JOIN LATERAL (VALUES (s.ozet), (s.asil_ozet)) o(ozet) WHERE o.ozet IS NOT NULL GROUP BY s.belge_id`,
  );
}
// Kilit önce ayrı alınır: birleşik okuma, beklenen komutun yazdığı sürüm satırlarını da görsün.
export async function belgeKilitle(db: Db, id: number): Promise<BelgeSatiri | null> {
  if ((await db.tek('SELECT 1 AS var FROM belge_merkezi_yonetim_belgesi WHERE id = $1 FOR UPDATE', [id])) === null) return null;
  return belge(db, id);
}

// Yalnız yayımlanmış ad ve numarada arar: bekleyen ad değişikliği okuyana görünmez. Sınır konmaz: kimin göreceğini `belgeGorur` süzer.
export function ara(db: Db, s: { sade: string; icinde: string; bas: string }): Promise<BelgeSatiri[]> {
  return db.sorgu<BelgeSatiri>(
    `${BELGE} WHERE b.kaldirildi IS NULL AND (public.arama_sade(y.numara) LIKE $2 OR public.arama_sade(y.ad) LIKE $2)
      ORDER BY (public.arama_sade(y.numara) = $1) DESC, (public.arama_sade(y.numara) LIKE $3) DESC, y.numara, b.id`,
    [s.sade, s.icinde, s.bas],
  );
}

export function numaradanBelge(db: Db, numara: string): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(`SELECT id FROM belge_merkezi_yonetim_belgesi WHERE ${SADE_NUMARA('numara')} = ${SADE_NUMARA('$1')}`, [numara]);
}
// Geri çevrilmiş belgenin bıraktığı kodlar.
export async function geriCevrilenKodlar(db: Db): Promise<string[]> {
  return (await db.sorgu<{ numara: string }>('SELECT numara FROM belge_merkezi_yonetim_geri_cevrilen_kod ORDER BY id')).map((r) => r.numara);
}
export async function kodGeriCevrilmisMi(db: Db, numara: string): Promise<boolean> {
  return (await db.tek(`SELECT 1 AS var FROM belge_merkezi_yonetim_geri_cevrilen_kod WHERE ${SADE_NUMARA('numara')} = ${SADE_NUMARA('$1')}`, [numara])) !== null;
}
export async function geriCevrilenKodYaz(db: Db, numara: string): Promise<void> {
  await db.sorgu('INSERT INTO belge_merkezi_yonetim_geri_cevrilen_kod (numara) VALUES ($1) ON CONFLICT DO NOTHING', [numara]);
}
export async function numaralarBasiyla(db: Db, bas: string): Promise<string[]> {
  return (await db.sorgu<{ numara: string }>('SELECT numara FROM belge_merkezi_yonetim_belgesi WHERE starts_with(numara, $1)', [bas])).map((r) => r.numara);
}

export async function belgeEkle(db: Db, b: YonetimBilgisi, kisiId: number): Promise<number> {
  const r = await db.tek<{ id: number }>(
    `INSERT INTO belge_merkezi_yonetim_belgesi (numara, ad, tur, bolum_id, gizlilik, kisitli, goren_roller, gozden_gecirme, olusturan_id, sistem_formu)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
    [b.numara, b.ad, b.tur, b.bolumId, b.gizlilik, b.kisitli, b.gorenRoller, b.gozdenGecirme, kisiId, b.sistemFormu ?? null],
  );
  return (r as { id: number }).id;
}
// `sistemFormu` verilmezse kayıtlı bağ kalır.
export function bilgiYaz(db: Db, id: number, b: YonetimBilgisi, surum: number, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE belge_merkezi_yonetim_belgesi SET numara = $2, ad = $3, tur = $4, bolum_id = $5, gizlilik = $6, kisitli = $7, goren_roller = $8, gozden_gecirme = $9,
            guncelleyen_id = $10, guncelleme = now(), surum = surum + 1, sistem_formu = CASE WHEN $12 THEN $13 ELSE sistem_formu END
      WHERE id = $1 AND surum = $11 RETURNING id`,
    [id, b.numara, b.ad, b.tur, b.bolumId, b.gizlilik, b.kisitli, b.gorenRoller, b.gozdenGecirme, kisiId, surum, b.sistemFormu !== undefined, b.sistemFormu ?? null],
  );
}
// Yalnız kitle yazılır; ad, bölüm, gizlilik yazısı ve gözden geçirme günü yerinde kalır.
export async function kitleYaz(db: Db, id: number, k: { kisitli: boolean; gorenRoller: number[] }): Promise<void> {
  await db.sorgu('UPDATE belge_merkezi_yonetim_belgesi SET kisitli = $2, goren_roller = $3 WHERE id = $1', [id, k.kisitli, k.gorenRoller]);
}
export function surumArtir(db: Db, id: number, surum: number, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    'UPDATE belge_merkezi_yonetim_belgesi SET surum = surum + 1, guncelleyen_id = $3, guncelleme = now() WHERE id = $1 AND surum = $2 RETURNING id', [id, surum, kisiId],
  );
}
export async function gozdenGecirmeYaz(db: Db, id: number, tarih: string | null): Promise<void> {
  await db.sorgu('UPDATE belge_merkezi_yonetim_belgesi SET gozden_gecirme = $2 WHERE id = $1', [id, tarih]);
}
export async function belgeKaldir(db: Db, id: number, neden: string, kisiId: number): Promise<void> {
  await db.sorgu('UPDATE belge_merkezi_yonetim_belgesi SET kaldirildi = now(), kaldiran_id = $2, kaldirma_nedeni = $3 WHERE id = $1', [id, kisiId, neden]);
}
export async function belgeSil(db: Db, id: number): Promise<void> {
  await db.sorgu('DELETE FROM belge_merkezi_yonetim_belgesi WHERE id = $1', [id]);
}

export interface SurumSatiri {
  id: number; durum: SurumDurumu; revNo: string | null; revTarihi: string | null; neDegisti: string | null;
  ozet: string | null; dosyaTuru: YonetimDosyaTuru; asilOzet: string | null; asilTuru: YonetimDosyaTuru | null; kagittan: boolean; hazirlayanId: number; hazirlandi: string;
  gonderenId: number | null; gonderildi: string | null; geriCevirenId: number | null; geriNeden: string | null; yayimlayanId: number | null; adinaId: number | null; yayimlandi: string | null;
}
const SURUM = `SELECT id, durum, rev_no AS "revNo", rev_tarihi::text AS "revTarihi", ne_degisti AS "neDegisti", ozet, dosya_turu AS "dosyaTuru", asil_ozet AS "asilOzet", asil_turu AS "asilTuru", kagittan, hazirlayan_id AS "hazirlayanId", ${zamanMetni('hazirlandi')} AS hazirlandi,
         gonderen_id AS "gonderenId", ${zamanMetni('gonderildi')} AS gonderildi, geri_ceviren_id AS "geriCevirenId", geri_neden AS "geriNeden",
         yayimlayan_id AS "yayimlayanId", adina_id AS "adinaId", ${zamanMetni('yayimlandi')} AS yayimlandi
    FROM belge_merkezi_yonetim_surumu`;
export function surumler(db: Db, belgeId: number): Promise<SurumSatiri[]> {
  return db.sorgu<SurumSatiri>(`${SURUM} WHERE belge_id = $1 ORDER BY id DESC`, [belgeId]);
}
export function surum(db: Db, belgeId: number, surumId: number): Promise<SurumSatiri | null> {
  return db.tek<SurumSatiri>(`${SURUM} WHERE belge_id = $1 AND id = $2`, [belgeId, surumId]);
}

export interface TaslakBilgisi { revNo: string | null; revTarihi: string | null; neDegisti: string | null; dosyalar: SurumDosyalari }
const dosyaDegerleri = (d: SurumDosyalari) => [d.dosya?.ozet ?? null, d.dosya?.tur ?? 'pdf', d.asil?.ozet ?? null, d.asil?.tur ?? null];
export async function surumEkle(db: Db, belgeId: number, t: TaslakBilgisi, kisiId: number): Promise<number> {
  const r = await db.tek<{ id: number }>(
    'INSERT INTO belge_merkezi_yonetim_surumu (belge_id, rev_no, rev_tarihi, ne_degisti, hazirlayan_id, ozet, dosya_turu, asil_ozet, asil_turu) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id',
    [belgeId, t.revNo, t.revTarihi, t.neDegisti, kisiId, ...dosyaDegerleri(t.dosyalar)],
  );
  return (r as { id: number }).id;
}
export async function taslakYaz(db: Db, surumId: number, t: TaslakBilgisi): Promise<void> {
  await db.sorgu(
    'UPDATE belge_merkezi_yonetim_surumu SET rev_no = $2, rev_tarihi = $3, ne_degisti = $4, ozet = $5, dosya_turu = $6, asil_ozet = $7, asil_turu = $8 WHERE id = $1',
    [surumId, t.revNo, t.revTarihi, t.neDegisti, ...dosyaDegerleri(t.dosyalar)],
  );
}
export async function surumSil(db: Db, surumId: number): Promise<void> {
  await db.sorgu('DELETE FROM belge_merkezi_yonetim_surumu WHERE id = $1', [surumId]);
}
export async function onayaGonder(db: Db, surumId: number, kisiId: number): Promise<void> {
  await db.sorgu(
    `UPDATE belge_merkezi_yonetim_surumu SET durum = 'onay-bekliyor', gonderen_id = $2, gonderildi = now(),
            geri_cevrilmisti = geri_cevrilmisti OR geri_neden IS NOT NULL, geri_ceviren_id = NULL, geri_neden = NULL WHERE id = $1`, [surumId, kisiId],
  );
}
export async function taslagaDondur(db: Db, surumId: number, geri: { kisiId: number; neden: string } | null): Promise<void> {
  await db.sorgu(`UPDATE belge_merkezi_yonetim_surumu SET durum = 'taslak', geri_ceviren_id = $2, geri_neden = $3 WHERE id = $1`, [surumId, geri?.kisiId ?? null, geri?.neden ?? null]);
}
// Önce yayındaki eskiye düşer: tek yayındaki sürüm kısıtı satır satır denetlenir.
export async function yayimla(db: Db, belgeId: number, surumId: number, y: { numara: string; ad: string; kisiId: number; adinaId: number | null; kagittan?: boolean }): Promise<void> {
  await db.sorgu(`UPDATE belge_merkezi_yonetim_surumu SET durum = 'eski' WHERE belge_id = $1 AND durum = 'yayinda'`, [belgeId]);
  await db.sorgu(
    `UPDATE belge_merkezi_yonetim_surumu SET durum = 'yayinda', numara = $2, ad = $3, yayimlayan_id = $4, adina_id = $5, yayimlandi = now(), kagittan = $6 WHERE id = $1`,
    [surumId, y.numara, y.ad, y.kisiId, y.adinaId, y.kagittan ?? false],
  );
}
// Kişinin o gün kâğıttan aldığı belgeler: Genel Müdür Yardımcısı'na giden özet günün toplamını söyler.
export async function kagittanSayisi(db: Db, kisiId: number, gunBasi: Date): Promise<number> {
  return (await db.tek<{ n: number }>('SELECT count(*)::int AS n FROM belge_merkezi_yonetim_surumu WHERE kagittan AND yayimlayan_id = $1 AND yayimlandi >= $2', [kisiId, gunBasi]))?.n ?? 0;
}

// Rolü okuyan listesinde tutan belgeler (4692 rol silme sorusu); yürürlükten kaldırılan düzenlenemediği için sayılmaz.
export async function roluSecenBelgeSayisi(db: Db, rolId: number): Promise<number> {
  return (await db.tek<{ n: number }>('SELECT count(*)::int AS n FROM belge_merkezi_yonetim_belgesi WHERE kaldirildi IS NULL AND $1 = ANY(goren_roller)', [rolId]))?.n ?? 0;
}

// 4970: Denetim Kaydı'nda iç numara yerine belge numarası; sürümde yanında revizyon.
export const belgeEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  'SELECT id, numara AS ad, id AS ust FROM belge_merkezi_yonetim_belgesi WHERE id = ANY($1::int[])', [idler],
);
export const surumEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT s.id, concat_ws(' Rev ', b.numara, s.rev_no) AS ad, b.id AS ust
     FROM belge_merkezi_yonetim_surumu s JOIN belge_merkezi_yonetim_belgesi b ON b.id = s.belge_id WHERE s.id = ANY($1::int[])`, [idler],
);
