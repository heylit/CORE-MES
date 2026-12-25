import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';

export interface SablonSatiri {
  id: number; kod: string; ad: string; kategori: string; kategori_id: number | null; durum: 'taslak' | 'yayinda' | 'arsiv'; yon: 'dikey' | 'yatay';
  dolduran_roller: number[]; onaylayan_roller: number[]; goren_roller: number[]; herkes_gorur: boolean; taslak: unknown; guncelleme: string | null; surum: number;
  rev_no: string | null; rev_tarihi: string | null; temel: string | null; turedigi_surum_id: number | null;
  kategori_kod: string | null; kisisel: boolean; bos_hucre: number; asil_no: string | null; asil_rev_no: string | null; asil_rev_tarihi: string | null;
}

const LISTE_SUTUNLARI = `s.id, s.kategori, s.kategori_id, s.durum, s.dolduran_roller, s.onaylayan_roller, s.goren_roller, s.herkes_gorur,
  ${zamanMetni('s.guncelleme')} AS guncelleme, s.surum, r.rev_no, r.rev_tarihi::text AS rev_tarihi, s.temel, s.turedigi_surum_id,
  (SELECT kod FROM formlar_kategori WHERE id = s.kategori_id) AS kategori_kod, s.kisisel, s.bos_hucre, s.asil_no, s.asil_rev_no, s.asil_rev_tarihi::text AS asil_rev_tarihi`;
const SABLON_SUTUNLARI = `${LISTE_SUTUNLARI}, s.kod, s.ad, s.yon, s.taslak`;
const SON_REV = `LEFT JOIN LATERAL (SELECT id, rev_no, rev_tarihi, kod, ad, yon FROM formlar_sablon_surumu WHERE sablon_id = s.id ORDER BY id DESC LIMIT 1) r ON true`;

// İçerik listeye girmez (tek form 1 MB olabilir). Doldurma tarafı yayımlanmış adı görür: bekleyen ad değişikliği taslağındır.
export function sablonlar(db: Db, yalnizYayinda: boolean): Promise<Omit<SablonSatiri, 'taslak'>[]> {
  const kaynak = yalnizYayinda ? 'r' : 's';
  return db.sorgu<Omit<SablonSatiri, 'taslak'>>(
    `SELECT ${LISTE_SUTUNLARI}, ${kaynak}.kod, ${kaynak}.ad, ${kaynak}.yon FROM formlar_sablon s ${SON_REV}
      WHERE NOT $1 OR (s.durum = 'yayinda' AND r.id IS NOT NULL)
      ORDER BY s.kategori, ${kaynak}.kod, s.id`,
    [yalnizYayinda],
  );
}

// Formun içindeki yazı: başlıklar, basılı hücreler, maddeler, seçenekler. Doldurma tarafı yalnız yayımlanmış içerikte arar;
// eşleşmenin varlığı da taslağı sızdırmaz. Form başına ilk eşleşen yazı döner.
const YAZI_YOLLARI = [
  '$.ogeler[*].baslik', '$.ogeler[*].ipucu', '$.ogeler[*].metin', '$.ogeler[*].hucreler[*].metin', '$.ogeler[*].maddeler[*]', '$.ogeler[*].secenekler[*]',
  '$.ogeler[*].olcutler[*].ad', '$.ogeler[*].sutunlar[*].ad', '$.ogeler[*].roller[*]', '$.ogeler[*].sabitSatirlar[*][*]',
];
export function icerikteAra(db: Db, icindeDeseni: string, yalnizYayinda: boolean): Promise<{ id: number; yazi: string }[]> {
  const kaynak = yalnizYayinda
    ? `(SELECT s.id, v.icerik FROM formlar_sablon s JOIN LATERAL (SELECT icerik FROM formlar_sablon_surumu WHERE sablon_id = s.id ORDER BY id DESC LIMIT 1) v ON true
         WHERE s.durum = 'yayinda')`
    : '(SELECT id, taslak AS icerik FROM formlar_sablon)';
  return db.sorgu<{ id: number; yazi: string }>(
    `SELECT f.id, left(y.yazi, 200) AS yazi FROM ${kaynak} f
       JOIN LATERAL (SELECT t.yazi FROM (${YAZI_YOLLARI.map((yol) => `SELECT jsonb_path_query(f.icerik, '${yol}') #>> '{}' AS yazi`).join(' UNION ALL ')}) t
                      WHERE public.arama_sade(t.yazi) LIKE $1 LIMIT 1) y ON true
      ORDER BY f.id`,
    [icindeDeseni],
  );
}

export function sablon(db: Db, id: number): Promise<SablonSatiri | null> {
  return db.tek<SablonSatiri>(`SELECT ${SABLON_SUTUNLARI} FROM formlar_sablon s ${SON_REV} WHERE s.id = $1`, [id]);
}

export function sablonKilitle(db: Db, id: number): Promise<SablonSatiri | null> {
  return db.tek<SablonSatiri>(`SELECT ${SABLON_SUTUNLARI} FROM formlar_sablon s ${SON_REV} WHERE s.id = $1 FOR UPDATE OF s`, [id]);
}

export interface SablonBilgiSatiri {
  kod: string; ad: string; kategori: string; kategoriId: number; yon: 'dikey' | 'yatay'; dolduranRoller: readonly number[]; onaylayanRoller: readonly number[];
  gorenRoller: readonly number[]; herkesGorur: boolean; kisisel: boolean;
}

export interface SablonBaslangici { taslak: unknown; temel: string | null; turedigiSurumId: number | null; bosHucre: number }
export async function sablonEkle(db: Db, b: SablonBilgiSatiri, bas: SablonBaslangici, kisiId: number): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO formlar_sablon (kod, ad, kategori, kategori_id, yon, dolduran_roller, onaylayan_roller, olusturan_id, taslak, temel, turedigi_surum_id, goren_roller, herkes_gorur, kisisel, bos_hucre)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12, $13, $14, $15) RETURNING id`,
    [b.kod, b.ad, b.kategori, b.kategoriId, b.yon, b.dolduranRoller, b.onaylayanRoller, kisiId, JSON.stringify(bas.taslak), bas.temel, bas.turedigiSurumId, b.gorenRoller, b.herkesGorur, b.kisisel, bas.bosHucre],
  );
  return (satir as { id: number }).id;
}

// Numara alınmışsa (aynı anda alan başka kişi dahil) satır açılmaz, null döner.
export interface AsilForm { no: string; revNo: string | null; revTarihi: string | null }
export async function sablonAl(db: Db, b: SablonBilgiSatiri, bas: SablonBaslangici, asil: AsilForm, kisiId: number): Promise<number | null> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO formlar_sablon (kod, ad, kategori, kategori_id, yon, olusturan_id, taslak, kisisel, bos_hucre, asil_no, asil_rev_no, asil_rev_tarihi)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11, $12) ON CONFLICT DO NOTHING RETURNING id`,
    [b.kod, b.ad, b.kategori, b.kategoriId, b.yon, kisiId, JSON.stringify(bas.taslak), b.kisisel, bas.bosHucre, asil.no, asil.revNo, asil.revTarihi],
  );
  return satir?.id ?? null;
}

// Paketteki numarayla duran form; alındıktan sonra numarası değiştirilmiş olabilir.
export function numaraninFormu(db: Db, no: string): Promise<{ id: number; kod: string } | null> {
  return db.tek(`SELECT id, kod FROM formlar_sablon WHERE kod = $1 OR asil_no = $1 ORDER BY (kod = $1) DESC LIMIT 1`, [no]);
}

export function sablonGuncelle(db: Db, id: number, b: SablonBilgiSatiri, taslak: unknown, bosHucre: number, surum: number, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE formlar_sablon SET kod = $2, ad = $3, kategori = $4, yon = $5, dolduran_roller = $6, onaylayan_roller = $7, taslak = $8::jsonb,
       guncelleyen_id = $9, guncelleme = now(), surum = surum + 1, kategori_id = $11, goren_roller = $12, herkes_gorur = $13, kisisel = $14, bos_hucre = $15
      WHERE id = $1 AND surum = $10 RETURNING id`,
    [id, b.kod, b.ad, b.kategori, b.yon, b.dolduranRoller, b.onaylayanRoller, JSON.stringify(taslak), kisiId, surum, b.kategoriId, b.gorenRoller, b.herkesGorur, b.kisisel, bosHucre],
  );
}

export function sablonDurumuYaz(db: Db, id: number, durum: 'yayinda' | 'arsiv', surum: number, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE formlar_sablon SET durum = $2, guncelleyen_id = $3, guncelleme = now(), surum = surum + 1 WHERE id = $1 AND surum = $4 RETURNING id`,
    [id, durum, kisiId, surum],
  );
}

export async function sablonVarMi(db: Db, id: number): Promise<boolean> {
  return (await db.tek('SELECT 1 AS var FROM formlar_sablon WHERE id = $1', [id])) !== null;
}

export function surumEkle(
  db: Db, s: { sablonId: number; revNo: string; revTarihi: string; ozet: string; kod: string; ad: string; yon: string; icerik: unknown }, kisiId: number,
): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `INSERT INTO formlar_sablon_surumu (sablon_id, rev_no, rev_tarihi, degisiklik_ozeti, kod, ad, yon, icerik, yayinlayan_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9) RETURNING id`,
    [s.sablonId, s.revNo, s.revTarihi, s.ozet, s.kod, s.ad, s.yon, JSON.stringify(s.icerik), kisiId],
  );
}

export interface RevizyonSatiri { id: number; rev_no: string; rev_tarihi: string; yayinlayan_id: number; zaman: string; ozet: string | null }
export function revizyonlar(db: Db, sablonId: number): Promise<RevizyonSatiri[]> {
  return db.sorgu<RevizyonSatiri>(
    `SELECT id, rev_no, rev_tarihi::text AS rev_tarihi, yayinlayan_id, ${zamanMetni('zaman')} AS zaman, degisiklik_ozeti AS ozet
       FROM formlar_sablon_surumu WHERE sablon_id = $1 ORDER BY id DESC`,
    [sablonId],
  );
}

export interface YayinSatiri {
  sablon_id: number; surum_id: number; kod: string; ad: string; kategori: string; yon: 'dikey' | 'yatay'; rev_no: string; rev_tarihi: string; icerik: unknown;
  durum: 'taslak' | 'yayinda' | 'arsiv';
}
export function sonYayin(db: Db, sablonId: number): Promise<YayinSatiri | null> {
  return db.tek<YayinSatiri>(
    `SELECT v.sablon_id, v.id AS surum_id, v.kod, v.ad, s.kategori, v.yon, v.rev_no, v.rev_tarihi::text AS rev_tarihi, v.icerik, s.durum
       FROM formlar_sablon_surumu v JOIN formlar_sablon s ON s.id = v.sablon_id
      WHERE v.sablon_id = $1 ORDER BY v.id DESC LIMIT 1`,
    [sablonId],
  );
}

export function yayinSurumu(db: Db, surumId: number): Promise<YayinSatiri | null> {
  return db.tek<YayinSatiri>(
    `SELECT v.sablon_id, v.id AS surum_id, v.kod, v.ad, s.kategori, v.yon, v.rev_no, v.rev_tarihi::text AS rev_tarihi, v.icerik, s.durum
       FROM formlar_sablon_surumu v JOIN formlar_sablon s ON s.id = v.sablon_id WHERE v.id = $1`,
    [surumId],
  );
}

// Doldurma izni şablonun güncel rol listesinden okunur; kilit aynı anda yayınla ya da arşivle ile yarışmasın diye.
export function doldurmaBilgisi(db: Db, sablonId: number): Promise<{ durum: 'taslak' | 'yayinda' | 'arsiv'; dolduran_roller: number[] } | null> {
  return db.tek(`SELECT durum, dolduran_roller FROM formlar_sablon WHERE id = $1 FOR SHARE`, [sablonId]);
}

export async function kayitNoVarMi(db: Db, no: string): Promise<boolean> {
  return (await db.tek('SELECT 1 AS var FROM formlar_kayit WHERE no = $1', [no])) !== null;
}

export interface BaglamSatiri { tur: string; id: number | null; kimlik: string | null; ad: string }
export async function kayitEkle(db: Db, no: string, surumId: number, kisiId: number, baglam: BaglamSatiri | null, cevaplar: unknown): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO formlar_kayit (no, sablon_surumu_id, hazirlayan_id, baglam_tur, baglam_id, baglam_kimlik, baglam_ad, cevaplar)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb) RETURNING id`,
    [no, surumId, kisiId, baglam?.tur ?? null, baglam?.id ?? null, baglam?.kimlik ?? null, baglam?.ad ?? null, JSON.stringify(cevaplar)],
  );
  return (satir as { id: number }).id;
}

export type KayitDurumu = 'taslak' | 'onay-bekliyor' | 'geri-gonderildi' | 'onaylandi';
export interface KayitSatiri {
  id: number; no: string; sablon_surumu_id: number; durum: KayitDurumu; cevaplar: unknown; hazirlayan_id: number;
  olusturma: string; guncelleme: string | null; onaylayan_id: number | null; onay_zamani: string | null; surum: number;
  baglam_tur: string | null; baglam_id: number | null; baglam_kimlik: string | null; baglam_ad: string | null;
}
const KAYIT_SUTUNLARI = `id, no, sablon_surumu_id, durum, cevaplar, hazirlayan_id, ${zamanMetni('olusturma')} AS olusturma,
  ${zamanMetni('guncelleme')} AS guncelleme, onaylayan_id, ${zamanMetni('onay_zamani')} AS onay_zamani, surum, baglam_tur, baglam_id, baglam_kimlik, baglam_ad`;

export function kayit(db: Db, id: number): Promise<KayitSatiri | null> {
  return db.tek<KayitSatiri>(`SELECT ${KAYIT_SUTUNLARI} FROM formlar_kayit WHERE id = $1`, [id]);
}

export function kayitKilitle(db: Db, id: number): Promise<KayitSatiri | null> {
  return db.tek<KayitSatiri>(`SELECT ${KAYIT_SUTUNLARI} FROM formlar_kayit WHERE id = $1 FOR UPDATE`, [id]);
}

export function cevaplariYaz(db: Db, id: number, cevaplar: unknown, surum: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE formlar_kayit SET cevaplar = $2::jsonb, guncelleme = now(), surum = surum + 1 WHERE id = $1 AND surum = $3 RETURNING id`,
    [id, JSON.stringify(cevaplar), surum],
  );
}

export async function kayitVarMi(db: Db, id: number): Promise<boolean> {
  return (await db.tek('SELECT 1 AS var FROM formlar_kayit WHERE id = $1', [id])) !== null;
}

// Onaya gönderirken son cevaplar da yazılır: kaydedilmemiş değişiklik onaya eksik gitmesin.
export function onayaGonder(db: Db, id: number, cevaplar: unknown, surum: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE formlar_kayit SET cevaplar = $2::jsonb, durum = 'onay-bekliyor', onaya_gonderme = now(), guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $3 RETURNING id`,
    [id, JSON.stringify(cevaplar), surum],
  );
}

export function geriGonder(db: Db, id: number, surum: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE formlar_kayit SET durum = 'geri-gonderildi', guncelleme = now(), surum = surum + 1 WHERE id = $1 AND surum = $2 RETURNING id`,
    [id, surum],
  );
}

export function onayla(db: Db, id: number, kisiId: number, surum: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE formlar_kayit SET durum = 'onaylandi', onaylayan_id = $2, onay_zamani = now(), guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $3 RETURNING id`,
    [id, kisiId, surum],
  );
}

// Rol listeleri şablonun güncel hâlinden okunur: kayıt açıldıktan sonra daraltılan liste kaydetmede ve onayda da geçerlidir.
export interface SablonRolSatiri { id: number; dolduran_roller: number[]; onaylayan_roller: number[]; goren_roller: number[]; herkes_gorur: boolean }
export function sablonRolleri(db: Db, sablonId: number): Promise<SablonRolSatiri | null> {
  return db.tek<SablonRolSatiri>(`SELECT id, dolduran_roller, onaylayan_roller, goren_roller, herkes_gorur FROM formlar_sablon WHERE id = $1`, [sablonId]);
}

export function butunSablonRolleri(db: Db): Promise<SablonRolSatiri[]> {
  return db.sorgu<SablonRolSatiri>(`SELECT id, dolduran_roller, onaylayan_roller, goren_roller, herkes_gorur FROM formlar_sablon`);
}

export type KayitOlayi = 'olusturdu' | 'kaydetti' | 'onaya-gonderdi' | 'geri-gonderdi' | 'onayladi';
export async function olayYaz(db: Db, kayitId: number, olay: KayitOlayi, kisiId: number, neden: string | null = null): Promise<void> {
  await db.sorgu(`INSERT INTO formlar_kayit_olayi (kayit_id, olay, kisi_id, neden) VALUES ($1, $2, $3, $4)`, [kayitId, olay, kisiId, neden]);
}

export async function ekOlayiYaz(db: Db, kayitId: number, olay: 'ek-ekledi' | 'ek-sildi', kisiId: number, oge: string, ad: string): Promise<void> {
  await db.sorgu('INSERT INTO formlar_kayit_olayi (kayit_id, olay, kisi_id, ek_oge, ek_ad) VALUES ($1, $2, $3, $4, $5)', [kayitId, olay, kisiId, oge, ad]);
}

// İlk onaya göndermeden önceki ekleme ve silmeler hazırlığın parçasıdır, geçmişte gösterilmez.
export interface EkOlayiSatiri { olay: 'ek-ekledi' | 'ek-sildi'; ek_oge: string; ek_ad: string; kisi_id: number; zaman: string }
export function ekOlaylari(db: Db, kayitId: number): Promise<EkOlayiSatiri[]> {
  return db.sorgu(
    `SELECT olay, ek_oge, ek_ad, kisi_id, ${zamanMetni('zaman')} AS zaman FROM formlar_kayit_olayi
      WHERE kayit_id = $1 AND olay IN ('ek-ekledi', 'ek-sildi')
        AND id > (SELECT min(id) FROM formlar_kayit_olayi WHERE kayit_id = $1 AND olay = 'onaya-gonderdi')
      ORDER BY id`,
    [kayitId],
  );
}

export function sonGeriGonderme(db: Db, kayitId: number): Promise<{ neden: string | null; kisi_id: number; zaman: string } | null> {
  return db.tek(
    `SELECT neden, kisi_id, ${zamanMetni('zaman')} AS zaman FROM formlar_kayit_olayi
      WHERE kayit_id = $1 AND olay = 'geri-gonderdi' ORDER BY id DESC LIMIT 1`,
    [kayitId],
  );
}

export interface KayitListeSatiri {
  id: number; no: string; sablon_id: number; kod: string; ad: string; rev_no: string; durum: KayitDurumu; hazirlayan_id: number;
  olusturma: string; guncelleme: string | null; baglam_tur: string | null; baglam_id: number | null; baglam_kimlik: string | null; baglam_ad: string | null;
}
export const KAYIT_LISTE_EN_COK = 200;
// Okunamayan kayıt sınırdan önce elenir: sonradan elenirse okunabilen eski kayıtlar listeye hiç girmez. sablonIdleri: bütün kayıtları okunan şablonlar.
export interface KayitListeSuzgeci {
  sablonId: number | null; durum: KayitDurumu | null; baglamTur: string | null; baglamId: number | null; baglamKimlik: string | null; kisiId: number; sablonIdleri: readonly number[];
}
export function kayitlar(db: Db, s: KayitListeSuzgeci): Promise<KayitListeSatiri[]> {
  return db.sorgu<KayitListeSatiri>(
    `SELECT k.id, k.no, v.sablon_id, v.kod, v.ad, v.rev_no, k.durum, k.hazirlayan_id,
            ${zamanMetni('k.olusturma')} AS olusturma, ${zamanMetni('k.guncelleme')} AS guncelleme, k.baglam_tur, k.baglam_id, k.baglam_kimlik, k.baglam_ad
       FROM formlar_kayit k JOIN formlar_sablon_surumu v ON v.id = k.sablon_surumu_id
      WHERE ($1::int IS NULL OR v.sablon_id = $1) AND ($2::text IS NULL OR k.durum = $2)
        AND ($3::text IS NULL OR (k.baglam_tur = $3 AND (k.baglam_id = $4 OR k.baglam_kimlik = $8)))
        AND (k.hazirlayan_id = $6 OR k.onaylayan_id = $6 OR v.sablon_id = ANY($7::int[]))
      ORDER BY k.olusturma DESC, k.id DESC LIMIT $5`,
    [s.sablonId, s.durum, s.baglamTur, s.baglamId, KAYIT_LISTE_EN_COK + 1, s.kisiId, s.sablonIdleri, s.baglamKimlik],
  );
}

// ---- 4102: bölümler, numara, ayar ----
export interface KategoriSatiri { id: number; kod: string; ad: string; sablon_sayisi: number; surum: number }
// Doldurma tarafı yalnız yayındaki formu olan bölümü ve o sayıyı görür; taslağın varlığı sayıdan anlaşılmaz.
export function kategoriler(db: Db, yalnizYayinda: boolean): Promise<KategoriSatiri[]> {
  return db.sorgu<KategoriSatiri>(
    `SELECT * FROM (SELECT k.id, k.kod, k.ad, k.surum,
              (SELECT count(*)::int FROM formlar_sablon s WHERE s.kategori_id = k.id AND (NOT $1 OR s.durum = 'yayinda')) AS sablon_sayisi
         FROM formlar_kategori k) b
      WHERE NOT $1 OR b.sablon_sayisi > 0 ORDER BY b.kod, b.id`,
    [yalnizYayinda],
  );
}

// Paketin bölümü: aynı kod, yoksa aynı ad. İkisi de yoksa açılır; aynı anda açan başkası varsa onunki okunur.
export async function kategoriBulYaDaAc(db: Db, kod: string, ad: string, kisiId: number): Promise<{ id: number; kod: string; ad: string }> {
  const bul = () => db.tek<{ id: number; kod: string; ad: string }>(
    `SELECT id, kod, ad FROM formlar_kategori
      WHERE kod = $1 OR lower(translate(ad, 'IİıŞĞÜÖÇ', 'iiişğüöç')) = lower(translate($2, 'IİıŞĞÜÖÇ', 'iiişğüöç')) ORDER BY (kod = $1) DESC LIMIT 1`, [kod, ad]);
  const var_ = await bul();
  if (var_ !== null) return var_;
  const yeni = await db.tek<{ id: number; kod: string; ad: string }>(
    `INSERT INTO formlar_kategori (kod, ad, olusturan_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING id, kod, ad`, [kod, ad, kisiId]);
  return yeni ?? (await bul()) as { id: number; kod: string; ad: string };
}

// Numara verirken bölüm satırı kilitlenir: aynı bölümde aynı anda açılan iki form aynı numarayı almaz.
export function kategoriKilitle(db: Db, id: number): Promise<{ id: number; kod: string; ad: string } | null> {
  return db.tek(`SELECT id, kod, ad FROM formlar_kategori WHERE id = $1 FOR UPDATE`, [id]);
}

export function kategori(db: Db, id: number): Promise<{ id: number; kod: string; ad: string } | null> {
  return db.tek(`SELECT id, kod, ad FROM formlar_kategori WHERE id = $1`, [id]);
}

export async function kategoriEkle(db: Db, kod: string, ad: string, kisiId: number): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO formlar_kategori (kod, ad, olusturan_id) VALUES ($1, $2, $3) RETURNING id`, [kod, ad, kisiId],
  );
  return (satir as { id: number }).id;
}

export function kategoriGuncelle(db: Db, id: number, kod: string, ad: string, surum: number, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE formlar_kategori SET kod = $2, ad = $3, guncelleyen_id = $4, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $5 RETURNING id`,
    [id, kod, ad, kisiId, surum],
  );
}

export async function kategoriVarMi(db: Db, id: number): Promise<boolean> {
  return (await db.tek('SELECT 1 AS var FROM formlar_kategori WHERE id = $1', [id])) !== null;
}

// Bölüm adı değişince şablonların kategori yazısı (liste ve başlık kopyası) da değişir; yayınlanmış revizyonlar değişmez.
export async function kategoriAdiniYay(db: Db, id: number, ad: string, kisiId: number): Promise<void> {
  await db.sorgu(
    `UPDATE formlar_sablon SET kategori = $2, guncelleyen_id = $3, guncelleme = now() WHERE kategori_id = $1 AND kategori <> $2`,
    [id, ad, kisiId],
  );
}

export async function numaraBasiylaKodlar(db: Db, bas: string): Promise<string[]> {
  const satirlar = await db.sorgu<{ kod: string }>(`SELECT kod FROM formlar_sablon WHERE starts_with(kod, $1)`, [bas]);
  return satirlar.map((s) => s.kod);
}

export function ayar(db: Db): Promise<{ numara_oneki: string | null; surum: number } | null> {
  return db.tek(`SELECT numara_oneki, surum FROM formlar_ayar WHERE tek`);
}

export function ayarYaz(db: Db, onek: string | null, surum: number, kisiId: number): Promise<{ surum: number } | null> {
  return db.tek(
    `UPDATE formlar_ayar SET numara_oneki = $1, guncelleyen_id = $2, guncelleme = now(), surum = surum + 1 WHERE tek AND surum = $3 RETURNING surum`,
    [onek, kisiId, surum],
  );
}

// Rolü dolduran, onaylayan ya da gören olarak seçen şablonlar. Arşiv sayılmaz: arşivlenen şablon düzenlenemez, rol ondan çıkarılamazdı.
export async function roluSecenSablonSayisi(db: Db, rolId: number): Promise<number> {
  const r = await db.tek<{ n: number }>(
    `SELECT count(*)::int AS n FROM formlar_sablon WHERE durum <> 'arsiv' AND ($1 = ANY(dolduran_roller) OR $1 = ANY(onaylayan_roller) OR $1 = ANY(goren_roller))`, [rolId]);
  return r?.n ?? 0;
}

// Yönetim belgesiyle ortak numara (4886): boşluk ve büyük, küçük harf ayırmaz. Alınan formun paketteki numarası da tutulur.
export async function formNumarasiVarMi(db: Db, numara: string): Promise<boolean> {
  return (await db.tek(
    `SELECT 1 AS var FROM formlar_sablon WHERE replace(public.arama_sade($1), ' ', '') IN (replace(public.arama_sade(kod), ' ', ''), replace(public.arama_sade(asil_no), ' ', '')) LIMIT 1`,
    [numara],
  )) !== null;
}

export function bolumler(db: Db): Promise<{ id: number; kod: string; ad: string }[]> {
  return db.sorgu('SELECT id, kod, ad FROM formlar_kategori ORDER BY kod, id');
}
