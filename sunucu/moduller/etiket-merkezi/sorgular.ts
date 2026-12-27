import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { BaskiDusumNedeni, BaskiSonucu, Yazici } from '#paylasilan/sozlesme/etiket-merkezi.ts';

const YAZICI_SUTUNLARI = 'id, ad, dil, dpi, baglanti, host(adres) AS adres, sade, aktif, surum';

export const yazicilariOku = (db: Db): Promise<Yazici[]> =>
  db.sorgu<Yazici>(`SELECT ${YAZICI_SUTUNLARI} FROM etiket_merkezi_yazici ORDER BY aktif DESC, ad, id`);

// Yazıcıyı son yazan; hiç düzenlenmemiş yazıcıda bu kişi açandır.
export const yaziciYazanlari = (db: Db): Promise<{ id: number; kisiId: number; zaman: string }[]> =>
  db.sorgu(`SELECT id, degistiren_kisi_id AS "kisiId", ${zamanMetni('degisme_zamani')} AS zaman FROM etiket_merkezi_yazici`);

export const yaziciOku = (db: Db, id: number): Promise<Yazici | null> =>
  db.tek<Yazici>(`SELECT ${YAZICI_SUTUNLARI} FROM etiket_merkezi_yazici WHERE id = $1`, [id]);

export async function yaziciVarMi(db: Db, id: number): Promise<boolean> {
  return (await db.tek<{ id: number }>('SELECT id FROM etiket_merkezi_yazici WHERE id = $1', [id])) !== null;
}

export interface YaziciYazimi { ad: string; dil: string; dpi: number; baglanti: string; adres: string | null; sade: boolean }

export const yaziciEkle = (db: Db, y: YaziciYazimi, kisiId: number): Promise<Yazici | null> =>
  db.tek<Yazici>(
    `INSERT INTO etiket_merkezi_yazici (ad, dil, dpi, baglanti, adres, sade, degistiren_kisi_id)
     VALUES ($1, $2, $3, $4, $5::inet, $6, $7) RETURNING ${YAZICI_SUTUNLARI}`,
    [y.ad, y.dil, y.dpi, y.baglanti, y.adres, y.sade, kisiId],
  );

export const yaziciGuncelle = (db: Db, id: number, y: YaziciYazimi & { aktif: boolean; surum: number }, kisiId: number): Promise<Yazici | null> =>
  db.tek<Yazici>(
    `UPDATE etiket_merkezi_yazici
        SET ad = $3, dil = $4, dpi = $5, baglanti = $6, adres = $7::inet, sade = $8, aktif = $9,
            degistiren_kisi_id = $10, degisme_zamani = now(), surum = surum + 1
      WHERE id = $1 AND surum = $2 RETURNING ${YAZICI_SUTUNLARI}`,
    [id, y.surum, y.ad, y.dil, y.dpi, y.baglanti, y.adres, y.sade, y.aktif, kisiId],
  );

export interface BaskiYazimi {
  // Tarayıcıdan yazdırmada (yazdirildi) yazıcı tanımı yoktur.
  yaziciId: number | null; sablonAnahtar: string; adet: number; kisiId: number; sonuc: BaskiSonucu; hata: string | null;
  kayit: { tur: string; idler: readonly number[] } | null;
}

// Baskı ve basılan kayıtlar tek komutta yazılır: biri yazılıp öteki eksik kalmaz.
export async function baskiEkle(db: Db, b: BaskiYazimi): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `WITH b AS (
       INSERT INTO etiket_merkezi_baski (yazici_id, sablon_anahtar, adet, kisi_id, sonuc, hata)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id
     ), k AS (
       INSERT INTO etiket_merkezi_baski_kaydi (baski_id, kaynak_tur, kaynak_id)
       SELECT b.id, $7, x FROM b, unnest($8::int[]) AS x WHERE $7::text IS NOT NULL
     )
     SELECT id FROM b`,
    [b.yaziciId, b.sablonAnahtar, b.adet, b.kisiId, b.sonuc, b.hata, b.kayit?.tur ?? null, b.kayit?.idler ?? []],
  );
  if (!satir) throw new Error('Baskı kaydı yazılamadı.');
  return satir.id;
}

export interface BaskiSatiri {
  id: number; zaman: string; yazici: string | null; sablonAnahtar: string; adet: number; kisiId: number; sonuc: BaskiSonucu; hata: string | null;
  kayitSayisi: number; dusum: BaskiDusumNedeni | null; kayitTuru: string | null; kayitIdler: number[]; pencerede: boolean;
}

// $2: "Çıkmadı" penceresinin başı (BEKLEYEN_GUN geriye). Defter tür adı kayıt türünden ayrıdır; çeviri servistedir.
export const sonBaskilar = (db: Db, sinir: number, pencereBasi: string): Promise<BaskiSatiri[]> =>
  db.sorgu<BaskiSatiri>(
    `SELECT b.id, ${zamanMetni('b.zaman')} AS zaman, y.ad AS yazici, b.sablon_anahtar AS "sablonAnahtar", b.adet,
            b.kisi_id AS "kisiId", b.sonuc, b.hata,
            (SELECT count(*)::int FROM etiket_merkezi_baski_kaydi k WHERE k.baski_id = b.id) AS "kayitSayisi",
            d.neden AS dusum,
            (SELECT min(k.kaynak_tur) FROM etiket_merkezi_baski_kaydi k WHERE k.baski_id = b.id) AS "kayitTuru",
            COALESCE((SELECT array_agg(k.kaynak_id ORDER BY k.kaynak_id) FROM etiket_merkezi_baski_kaydi k WHERE k.baski_id = b.id), '{}') AS "kayitIdler",
            b.zaman >= $2::timestamptz AS pencerede
       FROM etiket_merkezi_baski b LEFT JOIN etiket_merkezi_yazici y ON y.id = b.yazici_id
       LEFT JOIN etiket_merkezi_baski_dusumu d ON d.baski_id = b.id
      ORDER BY b.zaman DESC, b.id DESC LIMIT $1`,
    [sinir, pencereBasi],
  );

export interface DusumBaskisi { id: number; kisiId: number; sonuc: BaskiSonucu; kayitSayisi: number; pencerede: boolean; dusum: BaskiDusumNedeni | null }

export const dusumBaskisiOku = (db: Db, id: number, pencereBasi: string): Promise<DusumBaskisi | null> =>
  db.tek<DusumBaskisi>(
    `SELECT b.id, b.kisi_id AS "kisiId", b.sonuc, b.zaman >= $2::timestamptz AS pencerede, d.neden AS dusum,
            (SELECT count(*)::int FROM etiket_merkezi_baski_kaydi k WHERE k.baski_id = b.id) AS "kayitSayisi"
       FROM etiket_merkezi_baski b LEFT JOIN etiket_merkezi_baski_dusumu d ON d.baski_id = b.id WHERE b.id = $1`,
    [id, pencereBasi],
  );

// Aynı baskı bir kez düşer (yineleme ya da yarışan iki istek ikinci satır açmaz); ilk işaret geçerlidir.
export async function dusumEkle(db: Db, baskiId: number, neden: BaskiDusumNedeni, kisiId: number): Promise<void> {
  await db.sorgu(
    'INSERT INTO etiket_merkezi_baski_dusumu (baski_id, neden, kisi_id) VALUES ($1, $2, $3) ON CONFLICT (baski_id) DO NOTHING',
    [baskiId, neden, kisiId],
  );
}

export interface EtiketTuruSatiri {
  kod: string; ad: string; sahipModul: string; tetik: string; alanlar: string; sablonTuru: string | null; kayitTurleri: string[];
  durum: string; disaridakiYol: string | null;
}

export const etiketTurleriOku = (db: Db): Promise<EtiketTuruSatiri[]> =>
  db.sorgu<EtiketTuruSatiri>(
    `SELECT kod, ad, sahip_modul AS "sahipModul", tetik, alanlar, sablon_turu AS "sablonTuru", kayit_turleri AS "kayitTurleri",
            durum, disaridaki_yol AS "disaridakiYol"
       FROM etiket_merkezi_etiket_turu ORDER BY sira, kod`,
  );

// Kaydın son başarılı basımı (gönderildi, deftere yazılan indirme ya da tarayıcıdan yazdırma); hiç basılmamış kayıt haritada yoktur.
// "Çıkmadı" işaretli baskı (3598) basılmış sayılmaz.
export async function sonBasimlar(db: Db, kaynakTur: string, idler: readonly number[]): Promise<Map<number, string>> {
  if (idler.length === 0) return new Map();
  const satirlar = await db.sorgu<{ id: number; zaman: string }>(
    `SELECT k.kaynak_id AS id, ${zamanMetni('max(b.zaman)')} AS zaman
       FROM etiket_merkezi_baski_kaydi k JOIN etiket_merkezi_baski b ON b.id = k.baski_id
      WHERE k.kaynak_tur = $1 AND k.kaynak_id = ANY($2::int[]) AND b.sonuc IN ('gonderildi', 'indirildi', 'yazdirildi')
        AND NOT EXISTS (SELECT 1 FROM etiket_merkezi_baski_dusumu d WHERE d.baski_id = b.id)
      GROUP BY k.kaynak_id`,
    [kaynakTur, idler],
  );
  return new Map(satirlar.map((s) => [s.id, s.zaman]));
}

// 5353: türün basılmış sayılan (sonBasimlar ile aynı tanım) bütün kayıtları; "yalnız hiç basılmayanlar" bunları dışarıda bırakır.
export const basilmisIdler = async (db: Db, kaynakTur: string): Promise<number[]> =>
  (await db.sorgu<{ id: number }>(
    `SELECT DISTINCT k.kaynak_id AS id FROM etiket_merkezi_baski_kaydi k JOIN etiket_merkezi_baski b ON b.id = k.baski_id
      WHERE k.kaynak_tur = $1 AND b.sonuc IN ('gonderildi', 'indirildi', 'yazdirildi')
        AND NOT EXISTS (SELECT 1 FROM etiket_merkezi_baski_dusumu d WHERE d.baski_id = b.id)`,
    [kaynakTur],
  )).map((x) => x.id);

// 4871: kaydın basılmış sayılan bütün baskılarının zamanları (kaçıncı basım).
export async function basimZamanlari(db: Db, kaynakTur: string, idler: readonly number[]): Promise<Map<number, string[]>> {
  if (idler.length === 0) return new Map();
  const satirlar = await db.sorgu<{ id: number; zamanlar: string[] }>(
    `SELECT k.kaynak_id AS id, array_agg(${zamanMetni('b.zaman')} ORDER BY b.zaman) AS zamanlar
       FROM etiket_merkezi_baski_kaydi k JOIN etiket_merkezi_baski b ON b.id = k.baski_id
      WHERE k.kaynak_tur = $1 AND k.kaynak_id = ANY($2::int[]) AND b.sonuc IN ('gonderildi', 'indirildi', 'yazdirildi')
        AND NOT EXISTS (SELECT 1 FROM etiket_merkezi_baski_dusumu d WHERE d.baski_id = b.id)
      GROUP BY k.kaynak_id`,
    [kaynakTur, idler],
  );
  return new Map(satirlar.map((s) => [s.id, s.zamanlar]));
}

// 4871: son `dakika` içinde basılmış sayılan kayıtlar, kayıt başına en son baskı.
export const azOnceBasilanlar = (db: Db, kaynakTur: string, idler: readonly number[], dakika: number): Promise<{ id: number; zaman: string; kisiId: number; yazici: string | null }[]> =>
  db.sorgu(
    `SELECT DISTINCT ON (k.kaynak_id) k.kaynak_id AS id, ${zamanMetni('b.zaman')} AS zaman, b.kisi_id AS "kisiId", y.ad AS yazici
       FROM etiket_merkezi_baski_kaydi k JOIN etiket_merkezi_baski b ON b.id = k.baski_id LEFT JOIN etiket_merkezi_yazici y ON y.id = b.yazici_id
      WHERE k.kaynak_tur = $1 AND k.kaynak_id = ANY($2::int[]) AND b.sonuc IN ('gonderildi', 'indirildi', 'yazdirildi')
        AND b.zaman >= now() - make_interval(mins => $3::int)
        AND NOT EXISTS (SELECT 1 FROM etiket_merkezi_baski_dusumu d WHERE d.baski_id = b.id)
      ORDER BY k.kaynak_id, b.zaman DESC, b.id DESC`,
    [kaynakTur, idler, dakika],
  );

// Basılmayacak işareti (2223-4 a): yalnız eklenir; en son işaret geçerlidir.
export async function atlamaEkle(db: Db, tur: string, idler: readonly number[], kisiId: number): Promise<number> {
  const satirlar = await db.sorgu<{ id: number }>(
    'INSERT INTO etiket_merkezi_atlanan (tur, kaynak_id, kisi_id) SELECT $1, x, $3 FROM unnest($2::int[]) AS x RETURNING id',
    [tur, idler, kisiId],
  );
  return satirlar.length;
}

export async function sonAtlamalar(db: Db, tur: string, idler: readonly number[]): Promise<Map<number, string>> {
  if (idler.length === 0) return new Map();
  const satirlar = await db.sorgu<{ id: number; zaman: string }>(
    `SELECT kaynak_id AS id, ${zamanMetni('max(zaman)')} AS zaman FROM etiket_merkezi_atlanan
      WHERE tur = $1 AND kaynak_id = ANY($2::int[]) GROUP BY kaynak_id`,
    [tur, idler],
  );
  return new Map(satirlar.map((s) => [s.id, s.zaman]));
}

export interface SablonOlcusuSatiri { sablonAnahtar: string; genislik: number | null; yukseklik: number | null; kisiId: number; zaman: string }

// Şablon başına en son satır etkindir (3306 a); boş ölçülü son satır tasarım ölçüsüne dönüldüğünü söyler.
export const sablonOlculeriOku = (db: Db, anahtar?: string): Promise<SablonOlcusuSatiri[]> =>
  db.sorgu<SablonOlcusuSatiri>(
    `SELECT DISTINCT ON (sablon_anahtar) sablon_anahtar AS "sablonAnahtar", genislik::float8 AS genislik, yukseklik::float8 AS yukseklik,
            kisi_id AS "kisiId", ${zamanMetni('zaman')} AS zaman
       FROM etiket_merkezi_sablon_olcusu
      WHERE $1::text IS NULL OR sablon_anahtar = $1
      ORDER BY sablon_anahtar, id DESC`,
    [anahtar ?? null],
  );

export async function sablonOlcusuEkle(db: Db, anahtar: string, olcu: { genislik: number; yukseklik: number } | null, kisiId: number): Promise<void> {
  await db.sorgu(
    'INSERT INTO etiket_merkezi_sablon_olcusu (sablon_anahtar, genislik, yukseklik, kisi_id) VALUES ($1, $2, $3, $4)',
    [anahtar, olcu?.genislik ?? null, olcu?.yukseklik ?? null, kisiId],
  );
}

// Tür ve boyun (taban) varsayılan yerleşimi (3544, 3561 b): tabanın en son satırı etkindir.
export const varsayilanSablonlariOku = async (db: Db): Promise<Map<string, string>> => {
  const satirlar = await db.sorgu<{ tur: string; anahtar: string }>(
    'SELECT DISTINCT ON (sablon_taban) sablon_taban AS tur, sablon_anahtar AS anahtar FROM etiket_merkezi_varsayilan_sablon ORDER BY sablon_taban, id DESC',
  );
  return new Map(satirlar.map((s) => [s.tur, s.anahtar]));
};

export async function varsayilanSablonEkle(db: Db, taban: string, anahtar: string, kisiId: number): Promise<void> {
  await db.sorgu('INSERT INTO etiket_merkezi_varsayilan_sablon (sablon_taban, sablon_anahtar, kisi_id) VALUES ($1, $2, $3)', [taban, anahtar, kisiId]);
}
