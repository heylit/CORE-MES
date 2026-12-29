import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { adSirasi, adSirasiBirlesimi, durumSirasi, siralamaSql } from '#cekirdek/liste.ts';
import type { Dilim, SiralamaIstegi, SiralamaTanimi } from '#cekirdek/liste.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import { PROJE_DURUMLARI, PROJE_KATEGORI_KODLARI } from '#paylasilan/sozlesme/projeler.ts';
import type { ProjeDurumu, ProjeKategorisi, ProjeListesiSuzgeci } from '#paylasilan/sozlesme/projeler.ts';

export interface ProjeSatiri {
  id: number;
  kod: string;
  ad: string;
  durum: ProjeDurumu;
  firma_id: number | null;
  firma_kodu: string | null;
  // 4613 a
  kategori: ProjeKategorisi;
  // 4612 a: teklifi silinen bağsız proje arşivdedir.
  arsiv: boolean;
  siparis_id: number | null;
  // 4020 c: ana sipariş önde, sonra ekleniş sırasıyla bütün bağlı siparişler.
  siparis_idleri: number[];
  butce_tutari: string | null;
  butce_para_birimi: string | null;
  baslangic: string | null;
  bitis: string | null;
  bitis_bagli: boolean;
  aciklama: string | null;
  olusturan_id: number;
  olusturma: string;
  guncelleyen_id: number | null;
  guncelleme: string | null;
  surum: number;
}

const SECIM = `SELECT p.id, p.kod, p.ad, p.durum, p.firma_id, p.firma_kodu, p.kategori, p.arsiv, p.siparis_id,
                      ARRAY(SELECT ps.siparis_id FROM projeler_proje_siparis ps WHERE ps.proje_id = p.id
                             ORDER BY ps.ana DESC, ps.eklenme, ps.siparis_id) AS siparis_idleri,
                      p.butce_tutari, p.butce_para_birimi, p.baslangic, p.bitis, p.bitis_bagli,
                      p.aciklama, p.olusturan_id, p.guncelleyen_id, ${zamanMetni('p.olusturma')} AS olusturma, ${zamanMetni('p.guncelleme')} AS guncelleme, p.surum
                 FROM projeler_proje p`;

export type ProjeSiralamasi = NonNullable<ProjeListesiSuzgeci['sirala']>;
export const SIRALAMA: SiralamaTanimi<ProjeSiralamasi> = {
  sutunlar: {
    kod: { sql: 'p.kod', tur: 'metin' }, ad: { sql: 'p.ad', tur: 'metin' }, kategori: durumSirasi('p.kategori', PROJE_KATEGORI_KODLARI),
    firma: adSirasi('firma_sirasi'), firmaKodu: { sql: 'p.firma_kodu', tur: 'metin', bosOlabilir: true },
    baslangic: { sql: 'p.baslangic', tur: 'zaman', bosOlabilir: true }, bitis: { sql: 'p.bitis', tur: 'zaman', bosOlabilir: true },
    durum: durumSirasi('p.durum', PROJE_DURUMLARI),
  },
  ikincil: 'p.id',
  varsayilan: { sutun: 'p.kod', yon: 'artan' },
};

export interface ProjeSuzgeci {
  kalip: string | null;
  durum: ProjeDurumu | null;
  // 890 c: güncel (son) statüsü bu olan projeler.
  statuId: number | null;
  // 4613 a
  kategori: ProjeKategorisi | null;
  // 4612 a: arşiv ayrı görünümdür; varsayılan liste arşivi göstermez.
  arsiv: boolean;
}

const KOSUL = `WHERE ($1::text IS NULL OR p.kod ILIKE $1 OR p.ad ILIKE $1) AND ($2::text IS NULL OR p.durum = $2)
                 AND ($3::int IS NULL OR $3 = (SELECT k.statu_id FROM projeler_statu_kaydi k WHERE k.proje_id = p.id ORDER BY k.id DESC LIMIT 1))
                 AND ($4::text IS NULL OR p.kategori = $4) AND p.arsiv = $5`;
const kosulParametreleri = (s: ProjeSuzgeci): unknown[] => [s.kalip, s.durum, s.statuId, s.kategori, s.arsiv];

export async function projeSay(db: Db, s: ProjeSuzgeci): Promise<number> {
  const satir = await db.tek<{ toplam: number }>(`SELECT count(*)::int AS toplam FROM projeler_proje p ${KOSUL}`, kosulParametreleri(s));
  return satir?.toplam ?? 0;
}

export function projeSatirlari(db: Db, s: ProjeSuzgeci, siralama: SiralamaIstegi<ProjeSiralamasi>, firmaSirasi: readonly number[], dilim: Dilim): Promise<ProjeSatiri[]> {
  return db.sorgu<ProjeSatiri>(
    `${SECIM} ${adSirasiBirlesimi('firma_sirasi', 8, 'p.firma_id')} ${KOSUL} ORDER BY ${siralamaSql(SIRALAMA, siralama)} LIMIT $6 OFFSET $7`,
    [...kosulParametreleri(s), dilim.sinir, dilim.atla, [...firmaSirasi]],
  );
}

export function projeGetir(db: Db, id: number): Promise<ProjeSatiri | null> {
  return db.tek<ProjeSatiri>(`${SECIM} WHERE p.id = $1`, [id]);
}

// 4612 a: numara üretiminde dolu kod atlanır (iptal ve arşiv dahil: aynı kod yeniden açılmaz).
export async function projeKoduVarMi(db: Db, kod: string): Promise<boolean> {
  return (await db.tek('SELECT 1 FROM projeler_proje WHERE kod = $1', [kod])) !== null;
}

export function projeKodlaGetir(db: Db, kod: string): Promise<ProjeSatiri | null> {
  return db.tek<ProjeSatiri>(`${SECIM} WHERE p.kod = $1`, [kod]);
}

export function projeSecenekleri(db: Db, s: { yalnizAktif: boolean; firmaId: number | null }): Promise<ProjeSatiri[]> {
  return db.sorgu<ProjeSatiri>(
    `${SECIM} WHERE (NOT $1::boolean OR p.durum = 'aktif') AND ($2::int IS NULL OR p.firma_id = $2) ORDER BY p.kod, p.id`,
    [s.yalnizAktif, s.firmaId],
  );
}

export function projeAdlari(db: Db, idler: number[]): Promise<{ id: number; ad: string }[]> {
  return db.sorgu<{ id: number; ad: string }>('SELECT id, ad FROM projeler_proje WHERE id = ANY($1::int[])', [idler]);
}

// 4611: Logo proje aynasıyla karşılaştırma için bütün projelerin kodu (iptal dahil: aynı kod yeniden açılmaz).
export function tumProjeKodlari(db: Db): Promise<{ id: number; kod: string; ad: string }[]> {
  return db.sorgu<{ id: number; kod: string; ad: string }>('SELECT id, kod, ad FROM projeler_proje ORDER BY id');
}

// 4361: Kokpit plan sırasında emrin projesi kod ve adıyla.
export function projeKodAdlari(db: Db, idler: number[]): Promise<{ id: number; kod: string; ad: string }[]> {
  return db.sorgu<{ id: number; kod: string; ad: string }>('SELECT id, kod, ad FROM projeler_proje WHERE id = ANY($1::int[])', [idler]);
}

export function projeKodFirmalari(db: Db, idler: readonly number[]): Promise<{ id: number; kod: string; firmaId: number | null }[]> {
  return db.sorgu<{ id: number; kod: string; firmaId: number | null }>('SELECT id, kod, firma_id AS "firmaId" FROM projeler_proje WHERE id = ANY($1::int[])', [idler]);
}

export function siparisProjeleri(db: Db, siparisId: number): Promise<ProjeSatiri[]> {
  return db.sorgu<ProjeSatiri>(
    `${SECIM} WHERE EXISTS (SELECT 1 FROM projeler_proje_siparis ps WHERE ps.proje_id = p.id AND ps.siparis_id = $1) ORDER BY p.id`, [siparisId],
  );
}

export function siparisProjeBaglari(db: Db, siparisIdler: readonly number[]): Promise<{ siparisId: number; projeId: number }[]> {
  return db.sorgu<{ siparisId: number; projeId: number }>(
    'SELECT siparis_id AS "siparisId", proje_id AS "projeId" FROM projeler_proje_siparis WHERE siparis_id = ANY($1::int[]) ORDER BY proje_id', [siparisIdler],
  );
}

export interface KilitliProje {
  firma_id: number | null; firma_kodu: string | null; siparis_id: number | null; butce_tutari: string | null; butce_para_birimi: string | null; durum: string;
  kod: string; kategori: ProjeKategorisi;
}
export async function projeFirmasi(db: Db, id: number): Promise<KilitliProje | null> {
  return db.tek<KilitliProje>(
    'SELECT firma_id, firma_kodu, siparis_id, butce_tutari, butce_para_birimi, durum, kod, kategori FROM projeler_proje WHERE id = $1 FOR UPDATE', [id],
  );
}

export interface ProjeAlanlari {
  ad: string;
  firmaId: number | null;
  firmaKodu: string | null;
  baslangic: string | null;
  bitis: string | null;
  aciklama: string | null;
  butceTutari: string | null;
  butceParaBirimi: string | null;
}

export async function projeEkle(
  db: Db, kod: string, a: ProjeAlanlari & { kategori: ProjeKategorisi }, kisiId: number, siparisId: number | null = null, bitisBagli = false,
): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO projeler_proje (kod, ad, firma_id, baslangic, bitis, aciklama, olusturan_id, siparis_id, butce_tutari, butce_para_birimi, bitis_bagli, firma_kodu, kategori)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
    [kod, a.ad, a.firmaId, a.baslangic, a.bitis, a.aciklama, kisiId, siparisId, a.butceTutari, a.butceParaBirimi, bitisBagli, a.firmaKodu, a.kategori],
  );
  if (satir === null) throw new Error('Proje eklenemedi');
  return satir.id;
}

// Aynı anda iki talep açılırsa ikincisi ilkinin yazmasını bekler ve satır dönmez; proje bir kez açılır.
export function genelProjeEkle(db: Db, g: { kod: string; ad: string; kategori: ProjeKategorisi }, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `INSERT INTO projeler_proje (kod, ad, kategori, olusturan_id) VALUES ($1, $2, $3, $4) ON CONFLICT (kod) DO NOTHING RETURNING id`,
    [g.kod, g.ad, g.kategori, kisiId]);
}
export function projeyiYenidenAc(db: Db, id: number, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE projeler_proje SET durum = 'aktif', guncelleyen_id = $2, guncelleme = now(), surum = surum + 1 WHERE id = $1 AND durum <> 'aktif' RETURNING id`, [id, kisiId]);
}

// Sürüm tutmazsa satır dönmez; çağıran surumluGuncelle ile 404/409 ayırır. 3244 b: bitiş elle değişirse sipariş termini bağı kopar.
export function projeGuncelle(
  db: Db, id: number, a: ProjeAlanlari & { durum: ProjeDurumu }, surum: number, kisiId: number,
): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE projeler_proje
        SET ad = $2, firma_id = $3, baslangic = $4, bitis = $5, aciklama = $6, durum = $7,
            bitis_bagli = bitis_bagli AND bitis IS NOT DISTINCT FROM $5::date,
            butce_tutari = $10, butce_para_birimi = $11, firma_kodu = $12, guncelleyen_id = $8, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $9 RETURNING id`,
    [id, a.ad, a.firmaId, a.baslangic, a.bitis, a.aciklama, a.durum, kisiId, surum, a.butceTutari, a.butceParaBirimi, a.firmaKodu],
  );
}

// 3244 b: bitiş siparişin terminine yeniden bağlanır; sürüm tutmazsa satır dönmez.
export function projeBitisBagla(db: Db, id: number, termin: string, surum: number, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE projeler_proje SET bitis = $2, bitis_bagli = true, guncelleyen_id = $4, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $3 RETURNING id`,
    [id, termin, surum, kisiId],
  );
}

// 3244 b, 3254 a, 4020 c: bağlı ve aktif projenin bitişi siparişlerinin en geç terminine kayar. Başlangıcı terminden sonra olan proje
// değişmez (PRJ-04). Değişmediyse satır dönmez.
export function bagliBitisiKaydir(db: Db, projeId: number, termin: string, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE projeler_proje SET bitis = $2::date, guncelleyen_id = $3, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND bitis_bagli AND durum = 'aktif' AND bitis IS DISTINCT FROM $2::date
        AND (baslangic IS NULL OR baslangic <= $2::date)
      RETURNING id`,
    [projeId, termin, kisiId],
  );
}

// --- 4020 c: projenin siparişleri ---

// Proje satırı kilitlenir: eşzamanlı iki ekleme ve çıkarma sırayla yürür; sürüm artar.
// `anaOlur` false: taslak satış siparişinin bağı (4612 a) ana olmaz; sipariş onaylanınca projeAnaSiparisYaz ile ana olur.
export function projeSiparisEkle(db: Db, projeId: number, siparisId: number, kisiId: number, anaOlur = true): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `WITH ek AS (INSERT INTO projeler_proje_siparis (proje_id, siparis_id, ekleyen_id) VALUES ($1, $2, $3) RETURNING proje_id)
     UPDATE projeler_proje SET siparis_id = CASE WHEN $4::boolean THEN COALESCE(siparis_id, $2) ELSE siparis_id END,
            guncelleyen_id = $3, guncelleme = now(), surum = surum + 1
      WHERE id = (SELECT proje_id FROM ek) RETURNING id`,
    [projeId, siparisId, kisiId, anaOlur],
  );
}

// Siparişsiz projeye bağlı sipariş ana olur (tetikleyici ara tablodaki bağı ana işaretler); ana siparişi olan proje değişmez.
export function projeAnaSiparisYaz(db: Db, projeId: number, siparisId: number, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE projeler_proje SET siparis_id = $2, guncelleyen_id = $3, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND siparis_id IS NULL RETURNING id`,
    [projeId, siparisId, kisiId],
  );
}

export function projeSiparisCikar(db: Db, projeId: number, siparisId: number, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `WITH cik AS (DELETE FROM projeler_proje_siparis WHERE proje_id = $1 AND siparis_id = $2 AND NOT ana RETURNING proje_id)
     UPDATE projeler_proje SET guncelleyen_id = $3, guncelleme = now(), surum = surum + 1
      WHERE id = (SELECT proje_id FROM cik) RETURNING id`,
    [projeId, siparisId, kisiId],
  );
}

// 4020-2: aktif bir projeye bağlı siparişler (projeye eklerken seçiciden düşer).
export async function aktifProjeliSiparisler(db: Db, siparisIdleri: readonly number[]): Promise<Set<number>> {
  const satirlar = await db.sorgu<{ siparis_id: number }>(
    `SELECT DISTINCT ps.siparis_id FROM projeler_proje_siparis ps JOIN projeler_proje p ON p.id = ps.proje_id
      WHERE ps.siparis_id = ANY($1::int[]) AND p.durum = 'aktif'`, [[...siparisIdleri]],
  );
  return new Set(satirlar.map((s) => s.siparis_id));
}

export function projeyiKilitle(db: Db, projeId: number): Promise<{ id: number; durum: string; firma_id: number | null; surum: number } | null> {
  return db.tek(`SELECT id, durum, firma_id, surum FROM projeler_proje WHERE id = $1 FOR UPDATE`, [projeId]);
}

export async function projeVarMi(db: Db, id: number): Promise<boolean> {
  return (await db.tek('SELECT 1 AS var FROM projeler_proje WHERE id = $1', [id])) !== null;
}

// --- "Açan / düzenleyen" sütunu (5047) ---

export type IzliTablo = 'projeler_statu' | 'projeler_kilometre_tasi' | 'projeler_gorev' | 'projeler_gorev_sablonu';
// Düzenleyeni boş zaman gerçektir: sistemin kendi kapattığı görevde kişi yoktur.
export interface IzSatiri { id: number; acanId: number; acilis: string; duzenleyenId: number | null; duzenleme: string | null }
export function izSatirlari(db: Db, tablo: IzliTablo, idler: readonly number[]): Promise<IzSatiri[]> {
  if (idler.length === 0) return Promise.resolve([]);
  return db.sorgu<IzSatiri>(
    `SELECT id, olusturan_id AS "acanId", ${zamanMetni('olusturma')} AS acilis, guncelleyen_id AS "duzenleyenId", ${zamanMetni('guncelleme')} AS duzenleme
       FROM ${tablo} WHERE id = ANY($1::int[])`, [idler]);
}

// --- Proje yönetimi (890 c) ---

export interface StatuSatiri { id: number; ad: string; ton: string; sira: number; etkin: boolean; surum: number }
const STATU_SECIMI = 'SELECT id, ad, ton, sira, etkin, surum FROM projeler_statu';

export function statuler(db: Db, yalnizEtkin: boolean): Promise<StatuSatiri[]> {
  return db.sorgu<StatuSatiri>(`${STATU_SECIMI} WHERE (NOT $1::boolean OR etkin) ORDER BY sira, id`, [yalnizEtkin]);
}

export function statuGetir(db: Db, id: number): Promise<StatuSatiri | null> {
  return db.tek<StatuSatiri>(`${STATU_SECIMI} WHERE id = $1`, [id]);
}

export async function statuEkle(db: Db, g: { ad: string; ton: string; sira: number }, kisiId: number): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    'INSERT INTO projeler_statu (ad, ton, sira, olusturan_id) VALUES ($1, $2, $3, $4) RETURNING id', [g.ad, g.ton, g.sira, kisiId],
  );
  if (satir === null) throw new Error('Statü eklenemedi');
  return satir.id;
}

export function statuGuncelle(
  db: Db, id: number, g: { ad: string; ton: string; sira: number; etkin: boolean }, surum: number, kisiId: number,
): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE projeler_statu SET ad = $2, ton = $3, sira = $4, etkin = $5, guncelleyen_id = $6, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $7 RETURNING id`,
    [id, g.ad, g.ton, g.sira, g.etkin, kisiId, surum],
  );
}

export async function statuVarMi(db: Db, id: number): Promise<boolean> {
  return (await db.tek('SELECT 1 AS var FROM projeler_statu WHERE id = $1', [id])) !== null;
}

export async function ayarOku(db: Db): Promise<{ serbestStatu: boolean; surum: number }> {
  const s = await db.tek<{ serbestStatu: boolean; surum: number }>('SELECT serbest_statu AS "serbestStatu", surum FROM projeler_ayar');
  if (s === null) throw new Error('Projeler ayarı yok');
  return s;
}

export function ayarGuncelle(db: Db, serbestStatu: boolean, surum: number, kisiId: number): Promise<{ surum: number } | null> {
  return db.tek<{ surum: number }>(
    `UPDATE projeler_ayar SET serbest_statu = $1, guncelleyen_id = $2, guncelleme = now(), surum = surum + 1
      WHERE surum = $3 RETURNING surum`,
    [serbestStatu, kisiId, surum],
  );
}

export interface StatuKaydiSatiri {
  id: string; proje_id: number; statu_id: number | null; ad: string; ton: string | null; serbest_metin: string | null; notu: string | null;
  kisi_id: number; an: string;
}
const KAYIT_SECIMI = `SELECT k.id::text, k.proje_id, k.statu_id, coalesce(s.ad, k.serbest_metin) AS ad, s.ton, k.serbest_metin, k.notu, k.kisi_id,
                             ${zamanMetni('k.an')} AS an
                        FROM projeler_statu_kaydi k LEFT JOIN projeler_statu s ON s.id = k.statu_id`;

export function statuGecmisi(db: Db, projeId: number): Promise<StatuKaydiSatiri[]> {
  return db.sorgu<StatuKaydiSatiri>(`${KAYIT_SECIMI} WHERE k.proje_id = $1 ORDER BY k.id DESC`, [projeId]);
}

// Projelerin son statü kaydı, tek sorgu; kaydı olmayan proje sonuçta yoktur.
export function sonStatuler(db: Db, projeIdleri: readonly number[]): Promise<StatuKaydiSatiri[]> {
  return db.sorgu<StatuKaydiSatiri>(
    `${KAYIT_SECIMI} WHERE k.id IN (SELECT max(id) FROM projeler_statu_kaydi WHERE proje_id = ANY($1::int[]) GROUP BY proje_id)`,
    [projeIdleri],
  );
}

export async function statuKaydiEkle(
  db: Db, projeId: number, g: { statuId: number | null; metin: string | null; not: string | null }, kisiId: number,
): Promise<void> {
  await db.sorgu(
    'INSERT INTO projeler_statu_kaydi (proje_id, statu_id, serbest_metin, notu, kisi_id) VALUES ($1, $2, $3, $4, $5)',
    [projeId, g.statuId, g.metin, g.not, kisiId],
  );
}

// Yönetim yazmaları projeyi paylaşımlı kilitler: aynı anda kapatılan projeye görev yazılmaz.
export function projeDurumuKilitli(db: Db, id: number): Promise<{ durum: ProjeDurumu } | null> {
  return db.tek<{ durum: ProjeDurumu }>('SELECT durum FROM projeler_proje WHERE id = $1 FOR SHARE', [id]);
}

// TAK-1: iptal edilen ve arşivdeki proje takvimde yoktur; taşın günü taban tarihidir, gerçek tarihi yazılan taş kapanmıştır.
export interface TakvimSatiri { proje_id: number; tas_id: number | null; kod: string; ad: string; tas_ad: string | null; firma_id: number | null; tarih: string; bitti: boolean }
export function takvimProjeleri(db: Db, baslangic: string, bitis: string): Promise<TakvimSatiri[]> {
  return db.sorgu<TakvimSatiri>(
    `SELECT id AS proje_id, NULL::int AS tas_id, kod, ad, NULL::text AS tas_ad, firma_id, bitis AS tarih, durum = 'tamamlandi' AS bitti
       FROM projeler_proje WHERE bitis BETWEEN $1 AND $2 AND durum <> 'iptal' AND NOT arsiv ORDER BY bitis, id`,
    [baslangic, bitis],
  );
}
export function takvimTaslari(db: Db, baslangic: string, bitis: string): Promise<TakvimSatiri[]> {
  return db.sorgu<TakvimSatiri>(
    `SELECT p.id AS proje_id, t.id AS tas_id, p.kod, p.ad, t.ad AS tas_ad, p.firma_id, t.taban_tarih AS tarih,
            t.gercek_tarih IS NOT NULL OR p.durum = 'tamamlandi' AS bitti
       FROM projeler_kilometre_tasi t JOIN projeler_proje p ON p.id = t.proje_id
      WHERE t.taban_tarih BETWEEN $1 AND $2 AND t.etkin AND p.durum <> 'iptal' AND NOT p.arsiv ORDER BY t.taban_tarih, t.sira, t.id`,
    [baslangic, bitis],
  );
}

export interface KilometreTasiSatiri {
  id: number; proje_id: number; ad: string; sira: number; taban_tarih: string; gercek_tarih: string | null; etkin: boolean; surum: number;
}
const TAS_SECIMI = 'SELECT id, proje_id, ad, sira, taban_tarih, gercek_tarih, etkin, surum FROM projeler_kilometre_tasi';

export function kilometreTaslari(db: Db, projeId: number): Promise<KilometreTasiSatiri[]> {
  return db.sorgu<KilometreTasiSatiri>(`${TAS_SECIMI} WHERE proje_id = $1 ORDER BY sira, id`, [projeId]);
}

export function kilometreTasiKilitli(db: Db, id: number): Promise<KilometreTasiSatiri | null> {
  return db.tek<KilometreTasiSatiri>(`${TAS_SECIMI} WHERE id = $1 FOR UPDATE`, [id]);
}

export async function kilometreTasiVarMi(db: Db, id: number): Promise<boolean> {
  return (await db.tek('SELECT 1 AS var FROM projeler_kilometre_tasi WHERE id = $1', [id])) !== null;
}

export async function kilometreTasiEkle(
  db: Db, projeId: number, g: { ad: string; sira: number; tabanTarih: string }, kisiId: number,
): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    'INSERT INTO projeler_kilometre_tasi (proje_id, ad, sira, taban_tarih, olusturan_id) VALUES ($1, $2, $3, $4, $5) RETURNING id',
    [projeId, g.ad, g.sira, g.tabanTarih, kisiId],
  );
  if (satir === null) throw new Error('Kilometre taşı eklenemedi');
  return satir.id;
}

export function kilometreTasiGuncelle(
  db: Db, id: number, g: { ad: string; sira: number; gercekTarih: string | null; etkin: boolean }, surum: number, kisiId: number,
): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE projeler_kilometre_tasi SET ad = $2, sira = $3, gercek_tarih = $4, etkin = $5, guncelleyen_id = $6, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $7 RETURNING id`,
    [id, g.ad, g.sira, g.gercekTarih, g.etkin, kisiId, surum],
  );
}

// Geçmiş satırı önce yazılır; tetikleyici taban değişikliğini ancak aynı transaction'daki bu satırla kabul eder.
export async function tabanYenile(
  db: Db, id: number, eski: string, yeni: string, gerekce: string, surum: number, kisiId: number,
): Promise<{ id: number } | null> {
  await db.sorgu(
    'INSERT INTO projeler_kilometre_tasi_taban (kilometre_tasi_id, eski_tarih, yeni_tarih, gerekce, kisi_id) VALUES ($1, $2, $3, $4, $5)',
    [id, eski, yeni, gerekce, kisiId],
  );
  return db.tek<{ id: number }>(
    `UPDATE projeler_kilometre_tasi SET taban_tarih = $2, guncelleyen_id = $3, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $4 RETURNING id`,
    [id, yeni, kisiId, surum],
  );
}

export interface TabanKaydiSatiri { kilometre_tasi_id: number; eski_tarih: string; yeni_tarih: string; gerekce: string; kisi_id: number; an: string }
export function tabanGecmisi(db: Db, tasIdleri: readonly number[]): Promise<TabanKaydiSatiri[]> {
  return db.sorgu<TabanKaydiSatiri>(
    `SELECT kilometre_tasi_id, eski_tarih, yeni_tarih, gerekce, kisi_id, ${zamanMetni('an')} AS an
       FROM projeler_kilometre_tasi_taban WHERE kilometre_tasi_id = ANY($1::int[]) ORDER BY id`,
    [tasIdleri],
  );
}

export interface GorevSatiri {
  id: number; proje_id: number | null; kilometre_tasi_id: number | null; ad: string; aciklama: string | null; sorumlu_kisi_id: number | null;
  plan_baslangic: string; plan_bitis: string; gercek_baslangic: string | null; gercek_bitis: string | null; ilerleme: number; durum: string;
  onceki_gorev_id: number | null; surum: number;
  asama: string | null; yapan_rol_id: number | null; kontrol_kisi_id: number | null; kontrol_rol_id: number | null;
  yedek_kontrol_kisi_id: number | null; yedek_kontrol_rol_id: number | null; onaylandi: boolean; hazirlik_maddesi: string | null;
  kanit_zorunlu: boolean; olusturan_id: number; kabul_son: string | null;
  apqp_teslimat: string | null; kanit_no: string | null; kanit_rev: string | null; risk_notu: string | null;
  pfmea_malzeme_no: number | null;
}
const GOREV_SUTUNLARI = [
  'id', 'proje_id', 'kilometre_tasi_id', 'ad', 'aciklama', 'sorumlu_kisi_id', 'plan_baslangic', 'plan_bitis', 'gercek_baslangic', 'gercek_bitis',
  'ilerleme', 'durum', 'onceki_gorev_id', 'surum', 'asama', 'yapan_rol_id', 'kontrol_kisi_id', 'kontrol_rol_id', 'yedek_kontrol_kisi_id',
  'yedek_kontrol_rol_id', 'onaylandi', 'hazirlik_maddesi', 'kanit_zorunlu', 'olusturan_id', 'kabul_son',
  'apqp_teslimat', 'kanit_no', 'kanit_rev', 'risk_notu', 'pfmea_malzeme_no',
] as const;
const GOREV_ALANLARI = GOREV_SUTUNLARI.join(', ');
const GOREV_SECIMI = `SELECT ${GOREV_ALANLARI} FROM projeler_gorev`;

export function gorevler(db: Db, projeId: number): Promise<GorevSatiri[]> {
  return db.sorgu<GorevSatiri>(`${GOREV_SECIMI} WHERE proje_id = $1 ORDER BY plan_baslangic, id`, [projeId]);
}

export function gorevKilitli(db: Db, id: number): Promise<GorevSatiri | null> {
  return db.tek<GorevSatiri>(`${GOREV_SECIMI} WHERE id = $1 FOR UPDATE`, [id]);
}

// PRJ-59: kimlik sırasıyla kilitlenir; toplu iptalle aynı sıra (3580).
export function acikGorevlerKilitli(db: Db, projeId: number): Promise<{ id: number; surum: number }[]> {
  return db.sorgu<{ id: number; surum: number }>(
    "SELECT id, surum FROM projeler_gorev WHERE proje_id = $1 AND durum NOT IN ('bitti', 'iptal') ORDER BY id FOR UPDATE", [projeId]);
}
export async function acikGorevSay(db: Db, projeId: number): Promise<number> {
  return (await db.tek<{ n: number }>("SELECT count(*)::int AS n FROM projeler_gorev WHERE proje_id = $1 AND durum NOT IN ('bitti', 'iptal')", [projeId]))?.n ?? 0;
}

export async function gorevVarMi(db: Db, id: number): Promise<boolean> {
  return (await db.tek('SELECT 1 AS var FROM projeler_gorev WHERE id = $1', [id])) !== null;
}

// Projelerin görevleri ilerleme hesabı için (liste); tek sorgu.
export function projelerinGorevleri(
  db: Db, projeIdleri: readonly number[],
): Promise<{ proje_id: number; durum: string; ilerleme: number; plan_baslangic: string; plan_bitis: string }[]> {
  return db.sorgu(
    'SELECT proje_id, durum, ilerleme, plan_baslangic, plan_bitis FROM projeler_gorev WHERE proje_id = ANY($1::int[])', [projeIdleri],
  );
}

export interface GorevAlanlari {
  kilometreTasiId: number | null; ad: string; aciklama: string | null; sorumluKisiId: number | null; planBaslangic: string; planBitis: string;
  oncekiGorevId: number | null; asama: string | null; yapanRolId: number | null; kontrolKisiId: number | null; kontrolRolId: number | null;
  yedekKontrolKisiId: number | null; yedekKontrolRolId: number | null;
  // 3458: verilmezse eklemede false, düzenlemede olduğu gibi kalır.
  kanitZorunlu?: boolean | undefined;
  // 4141 a: rol ve kişi birlikte seçilen görevde rol; kişi geri çevirince görev bu rolün havuzuna düşer.
  ustlenilenRolId?: number | null | undefined;
  // 4141: kişi bu güne kadar başlatmazsa görev üstlenilen rolün havuzuna düşer (yalnız ustlenilenRolId ile).
  kabulSon?: string | null | undefined;
  // 4205 D2: APQP takip satırına bağlı görev (teslimat anahtarı); verilmezse bağsız.
  apqpTeslimat?: string | null | undefined;
}

export async function gorevEkle(db: Db, projeId: number, g: GorevAlanlari, kisiId: number): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO projeler_gorev (proje_id, kilometre_tasi_id, ad, aciklama, sorumlu_kisi_id, plan_baslangic, plan_bitis, onceki_gorev_id, olusturan_id,
                                 asama, yapan_rol_id, kontrol_kisi_id, kontrol_rol_id, yedek_kontrol_kisi_id, yedek_kontrol_rol_id, kanit_zorunlu,
                                 ustlenilen_rol_id, kabul_son, apqp_teslimat)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19) RETURNING id`,
    [projeId, g.kilometreTasiId, g.ad, g.aciklama, g.sorumluKisiId, g.planBaslangic, g.planBitis, g.oncekiGorevId, kisiId,
      g.asama, g.yapanRolId, g.kontrolKisiId, g.kontrolRolId, g.yedekKontrolKisiId, g.yedekKontrolRolId, g.kanitZorunlu ?? false,
      g.ustlenilenRolId ?? null, g.kabulSon ?? null, g.apqpTeslimat ?? null],
  );
  if (satir === null) throw new Error('Görev eklenemedi');
  return satir.id;
}

export function gorevGuncelle(
  db: Db, id: number,
  g: GorevAlanlari & { gercekBaslangic: string | null; gercekBitis: string | null; ilerleme: number; durum: string },
  surum: number, kisiId: number,
): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE projeler_gorev
        SET kilometre_tasi_id = $2, ad = $3, aciklama = $4, sorumlu_kisi_id = $5, plan_baslangic = $6, plan_bitis = $7, onceki_gorev_id = $8,
            gercek_baslangic = $9, gercek_bitis = $10, ilerleme = $11, durum = $12, guncelleyen_id = $13, guncelleme = now(), surum = surum + 1,
            asama = $15, yapan_rol_id = $16, kontrol_kisi_id = $17, kontrol_rol_id = $18, yedek_kontrol_kisi_id = $19, yedek_kontrol_rol_id = $20,
            onaylandi = onaylandi AND $12 = 'bitti', kanit_zorunlu = COALESCE($21, kanit_zorunlu),
            ustlenilen_rol_id = CASE WHEN sorumlu_kisi_id IS NOT DISTINCT FROM $5::int AND $16::int IS NULL THEN ustlenilen_rol_id END,
            kabul_son = CASE WHEN sorumlu_kisi_id IS NOT DISTINCT FROM $5::int AND $16::int IS NULL AND durum = 'yapilacak' AND $12 = 'yapilacak' THEN kabul_son END
      WHERE id = $1 AND surum = $14 RETURNING id`,
    [id, g.kilometreTasiId, g.ad, g.aciklama, g.sorumluKisiId, g.planBaslangic, g.planBitis, g.oncekiGorevId,
      g.gercekBaslangic, g.gercekBitis, g.ilerleme, g.durum, kisiId, surum,
      g.asama, g.yapanRolId, g.kontrolKisiId, g.kontrolRolId, g.yedekKontrolKisiId, g.yedekKontrolRolId, g.kanitZorunlu ?? null],
  );
}

export async function oncekiEslemesi(db: Db, projeId: number): Promise<Map<number, number | null>> {
  const s = await db.sorgu<{ id: number; onceki: number | null }>(
    'SELECT id, onceki_gorev_id AS onceki FROM projeler_gorev WHERE proje_id = $1', [projeId],
  );
  return new Map(s.map((x) => [x.id, x.onceki]));
}

// --- 3269: görev akışı ---

// Akış yazmaları sürüm koşulludur; tarih sunucunun günüdür. Bitmeyen görev gerçek bitiş taşımaz.
export function gorevUstlen(db: Db, id: number, kisiId: number, surum: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE projeler_gorev SET sorumlu_kisi_id = $2, ustlenilen_rol_id = yapan_rol_id, yapan_rol_id = NULL, guncelleyen_id = $2, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $3 AND sorumlu_kisi_id IS NULL RETURNING id`,
    [id, kisiId, surum],
  );
}

export function gorevBasla(db: Db, id: number, kisiId: number, surum: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE projeler_gorev SET durum = 'suruyor', gercek_baslangic = COALESCE(gercek_baslangic, current_date), kabul_son = NULL,
            guncelleyen_id = $2, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $3 RETURNING id`,
    [id, kisiId, surum],
  );
}

// Adımı olan görevde kontrole giderken ilerleme verilir (bütün adımlar işaretlendi); adımsız görevde kişinin yazdığı kalır.
export function gorevBitir(
  db: Db, id: number, durum: 'kontrolde' | 'bitti', kisiId: number, surum: number, ilerleme: number | null = null,
): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE projeler_gorev SET durum = $2, gercek_baslangic = LEAST(COALESCE(gercek_baslangic, current_date), current_date),
            gercek_bitis = CASE WHEN $2 = 'bitti' THEN current_date ELSE NULL END,
            ilerleme = CASE WHEN $2 = 'bitti' THEN 100 ELSE COALESCE($5::int, ilerleme) END,
            guncelleyen_id = $3, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $4 RETURNING id`,
    [id, durum, kisiId, surum, ilerleme],
  );
}

export function gorevOnayla(db: Db, id: number, kisiId: number, surum: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE projeler_gorev SET durum = 'bitti', onaylandi = true, gercek_baslangic = LEAST(COALESCE(gercek_baslangic, current_date), current_date),
            gercek_bitis = current_date, ilerleme = 100, guncelleyen_id = $2, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $3 RETURNING id`,
    [id, kisiId, surum],
  );
}

export function gorevIptal(db: Db, id: number, kisiId: number, surum: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE projeler_gorev SET durum = 'iptal', guncelleyen_id = $2, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $3 RETURNING id`,
    [id, kisiId, surum],
  );
}

// 3396 Risk K-A: emri kapanan (biten, iptal edilen ya da silinen) açık hazırlık görevi sistemce iptal olur; kişi yazılmaz.
// Emre bağlı açık hazırlık görevleri; kontroldekiler dahil (emri kapanınca onlar da iptal olur, kontrol bildirimi kapanır).
export function emreBagliAcikHazirliklar(db: Db): Promise<{ id: number; hazirlik_emri_id: number }[]> {
  return db.sorgu(
    `SELECT id, hazirlik_emri_id FROM projeler_gorev
      WHERE hazirlik_maddesi IS NOT NULL AND hazirlik_emri_id IS NOT NULL AND durum IN ('yapilacak', 'suruyor', 'bekliyor', 'kontrolde') ORDER BY id`,
  );
}
// 3576: iptal edilen emirlerin açık hazırlık görevleri (kontroldekiler dahil); ekran sayıyı gösterir, iptal olayı kapatır.
export function emirlerinAcikHazirliklari(db: Db, emirIdleri: readonly number[]): Promise<{ id: number }[]> {
  return db.sorgu(
    `SELECT id FROM projeler_gorev
      WHERE hazirlik_maddesi IS NOT NULL AND hazirlik_emri_id = ANY($1::int[]) AND durum IN ('yapilacak', 'suruyor', 'bekliyor', 'kontrolde') ORDER BY id`,
    [[...emirIdleri]],
  );
}
// 4391: dağıtılan üst kaydın açık hazırlık görevleri ve adımları (partilere kopya için).
export interface TasinacakGorev { id: number; isEmriId: number | null; adimlar: { sira: number; ad: string; yapildi: boolean; yapanId: number | null; an: string | null; isEmriId: number | null }[] }
export function emrinTasinacakHazirliklari(db: Db, emirId: number): Promise<TasinacakGorev[]> {
  return db.sorgu(
    `SELECT g.id, g.hazirlik_is_emri_id AS "isEmriId",
            COALESCE((SELECT json_agg(json_build_object('sira', a.sira, 'ad', a.ad, 'yapildi', a.yapildi, 'yapanId', a.yapan_id, 'an', a.an, 'isEmriId', a.hazirlik_is_emri_id) ORDER BY a.sira)
                        FROM projeler_gorev_adimi a WHERE a.gorev_id = g.id), '[]'::json) AS adimlar
       FROM projeler_gorev g
      WHERE g.hazirlik_maddesi IS NOT NULL AND g.hazirlik_emri_id = $1 AND g.durum IN ('yapilacak', 'suruyor', 'bekliyor', 'kontrolde') ORDER BY g.id`,
    [emirId],
  );
}
// 4391: görevin partiye kopyası: atama, tarih, durum ve onay aynen; kimlik, sürüm ve oluşturma yeni, toplantı ve APQP bağı yok. Aynı emre
// aynı madde ikinci kez yazılmaz (hazırlık tekil dizini); yazılmadıysa null.
export function hazirlikGoreviKopyala(db: Db, kaynakId: number, emirId: number, isEmriId: number | null, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `INSERT INTO projeler_gorev (proje_id, kilometre_tasi_id, ad, aciklama, sorumlu_kisi_id, plan_baslangic, plan_bitis, gercek_baslangic, gercek_bitis, ilerleme,
                                 durum, onceki_gorev_id, olusturan_id, guncelleyen_id, guncelleme, asama, yapan_rol_id, kontrol_rol_id, kontrol_kisi_id,
                                 yedek_kontrol_rol_id, yedek_kontrol_kisi_id, onaylandi, hazirlik_maddesi, hazirlik_emri_id, hazirlik_is_emri_id,
                                 kanit_zorunlu, ustlenilen_rol_id, kabul_son, kanit_no, kanit_rev, risk_notu)
     SELECT proje_id, kilometre_tasi_id, ad, aciklama, sorumlu_kisi_id, plan_baslangic, plan_bitis, gercek_baslangic, gercek_bitis, ilerleme,
            durum, onceki_gorev_id, olusturan_id, $4, now(), asama, yapan_rol_id, kontrol_rol_id, kontrol_kisi_id,
            yedek_kontrol_rol_id, yedek_kontrol_kisi_id, onaylandi, hazirlik_maddesi, $2, $3,
            kanit_zorunlu, ustlenilen_rol_id, kabul_son, kanit_no, kanit_rev, risk_notu
       FROM projeler_gorev WHERE id = $1
     ON CONFLICT (hazirlik_emri_id, (COALESCE(hazirlik_is_emri_id, 0)), hazirlik_maddesi) WHERE hazirlik_maddesi IS NOT NULL AND durum <> 'iptal' DO NOTHING
     RETURNING id`,
    [kaynakId, emirId, isEmriId, kisiId],
  );
}
export async function gorevAdimiKopyala(
  db: Db, gorevId: number, a: { sira: number; ad: string; yapildi: boolean; yapanId: number | null; an: string | null; isEmriId: number | null },
): Promise<void> {
  await db.sorgu('INSERT INTO projeler_gorev_adimi (gorev_id, sira, ad, yapildi, yapan_id, an, hazirlik_is_emri_id) VALUES ($1, $2, $3, $4, $5, $6, $7)',
    [gorevId, a.sira, a.ad, a.yapildi, a.yapanId, a.an, a.isEmriId]);
}
// 4391: partilere taşınan görev üst kayıtta kapanır; kapatan dağıtan kişidir (geçmişe olay ayrıca yazılır).
export function tasinanGoreviKapat(db: Db, id: number, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE projeler_gorev SET durum = 'iptal', guncelleyen_id = $2, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND hazirlik_maddesi IS NOT NULL AND durum IN ('yapilacak', 'suruyor', 'bekliyor', 'kontrolde') RETURNING id`,
    [id, kisiId],
  );
}

export function hazirlikGoreviniKapat(db: Db, id: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE projeler_gorev SET durum = 'iptal', guncelleyen_id = NULL, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND hazirlik_maddesi IS NOT NULL AND durum IN ('yapilacak', 'suruyor', 'bekliyor', 'kontrolde') RETURNING id`,
    [id],
  );
}

export function gorevGeriGonder(db: Db, id: number, kisiId: number, surum: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE projeler_gorev SET durum = 'suruyor', guncelleyen_id = $2, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $3 RETURNING id`,
    [id, kisiId, surum],
  );
}

// 3458-4 a: geri çevrilen görev kişiden düşer; üstlenilmiş rol görevi o role döner, kişiye atanmış görev atanmamış kalır.
// Durum ve ilerleme olduğu gibi kalır (sürüyorsa yeni yapan sürdürür).
export function gorevGeriCevir(db: Db, id: number, kisiId: number, surum: number): Promise<{ yapan_rol_id: number | null } | null> {
  return db.tek<{ yapan_rol_id: number | null }>(
    `UPDATE projeler_gorev SET sorumlu_kisi_id = NULL, yapan_rol_id = ustlenilen_rol_id, ustlenilen_rol_id = NULL, kabul_son = NULL,
            guncelleyen_id = $2, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $3 AND sorumlu_kisi_id = $2 RETURNING yapan_rol_id`,
    [id, kisiId, surum],
  );
}

export function gorevOlusturani(db: Db, id: number): Promise<number | null> {
  return db.tek<{ olusturan_id: number }>('SELECT olusturan_id FROM projeler_gorev WHERE id = $1', [id]).then((r) => r?.olusturan_id ?? null);
}

export async function gorevOlayiEkle(db: Db, gorevId: number, olay: string, kisiId: number, gerekce: string | null): Promise<void> {
  await db.sorgu('INSERT INTO projeler_gorev_olayi (gorev_id, olay, kisi_id, gerekce) VALUES ($1, $2, $3, $4)', [gorevId, olay, kisiId, gerekce]);
}

export interface GorevOlayiSatiri { olay: string; kisi_id: number; gerekce: string | null; an: string }
export function gorevOlaylari(db: Db, gorevId: number): Promise<GorevOlayiSatiri[]> {
  return db.sorgu<GorevOlayiSatiri>(
    `SELECT olay, kisi_id, gerekce, ${zamanMetni('an')} AS an FROM projeler_gorev_olayi WHERE gorev_id = $1 ORDER BY id DESC`, [gorevId],
  );
}

// 3905: kişinin üzerinde akış olayı (üstlen, başla, bitir, onay, geri, çevir, iptal) bulunan görevler.
export async function isledigiGorevler(db: Db, kisiId: number, gorevIdleri: readonly number[]): Promise<Set<number>> {
  if (gorevIdleri.length === 0) return new Set();
  const s = await db.sorgu<{ gorev_id: number }>(
    'SELECT DISTINCT gorev_id FROM projeler_gorev_olayi WHERE kisi_id = $1 AND gorev_id = ANY($2::int[])', [kisiId, gorevIdleri],
  );
  return new Set(s.map((x) => x.gorev_id));
}

// 3905: görünürlük süzgecinin okuduğu atama alanları (hazırlık matrisi gibi başka satır biçiminden gelen görev kimlikleri için).
export function gorevAtamalari(db: Db, gorevIdleri: readonly number[]): Promise<GorevSatiri[]> {
  return gorevIdleri.length === 0 ? Promise.resolve([]) : db.sorgu<GorevSatiri>(`${GOREV_SECIMI} WHERE id = ANY($1::int[])`, [gorevIdleri]);
}

// Tek sırayla kilitler: aynı görevleri alan iki yazma birbirini kilitlemez.
export function gorevAtamalariKilitli(db: Db, gorevIdleri: readonly number[]): Promise<GorevSatiri[]> {
  return gorevIdleri.length === 0 ? Promise.resolve([]) : db.sorgu<GorevSatiri>(`${GOREV_SECIMI} WHERE id = ANY($1::int[]) ORDER BY id FOR UPDATE`, [gorevIdleri]);
}

// Görevi son bitiren kişi ve bu "bitti"den beri geçen tam gün: kontrol kuralı (yapan kontrol edemez, yedek süresi) bunu kullanır.
export async function sonBitirenler(db: Db, gorevIdleri: readonly number[]): Promise<Map<number, { kisiId: number; gun: number }>> {
  if (gorevIdleri.length === 0) return new Map();
  const s = await db.sorgu<{ gorev_id: number; kisi_id: number; gun: number }>(
    `SELECT DISTINCT ON (gorev_id) gorev_id, kisi_id, floor(extract(epoch FROM now() - an) / 86400)::int AS gun
       FROM projeler_gorev_olayi WHERE olay = 'bitti' AND gorev_id = ANY($1::int[]) ORDER BY gorev_id, id DESC`,
    [gorevIdleri],
  );
  return new Map(s.map((x) => [x.gorev_id, { kisiId: x.kisi_id, gun: x.gun }]));
}

export function gorevGetir(db: Db, id: number): Promise<GorevSatiri | null> {
  return db.tek<GorevSatiri>(`${GOREV_SECIMI} WHERE id = $1`, [id]);
}

// Proje görevlerim adayları (3842-1 b: projesiz toplantı görevi de): aktif projede kişiye ya da rolüne açık, kontrolü kişiye ya da rolüne düşen ve kişinin bitirip
// kontrolde bekleyen görevler. Kesin seçim kurallar.ts gorevlerimTuru'ndadır.
export type GorevlerimSatiri = GorevSatiri & { proje_kod: string | null; proje_ad: string | null };
export function gorevlerimAdaylari(db: Db, kisiId: number, rolIdleri: readonly number[]): Promise<GorevlerimSatiri[]> {
  return db.sorgu<GorevlerimSatiri>(
    `SELECT ${GOREV_SUTUNLARI.map((a) => `g.${a}`).join(', ')}, p.kod AS proje_kod, p.ad AS proje_ad
       FROM projeler_gorev g LEFT JOIN projeler_proje p ON p.id = g.proje_id
      WHERE (g.proje_id IS NULL OR p.durum = 'aktif') AND g.durum NOT IN ('bitti', 'iptal')
        AND (g.sorumlu_kisi_id = $1 OR g.yapan_rol_id = ANY($2::int[])
             OR (g.durum = 'kontrolde' AND (g.kontrol_kisi_id = $1 OR g.kontrol_rol_id = ANY($2::int[])
                                            OR g.yedek_kontrol_kisi_id = $1 OR g.yedek_kontrol_rol_id = ANY($2::int[])
                                            OR EXISTS (SELECT 1 FROM projeler_gorev_olayi o WHERE o.gorev_id = g.id AND o.olay = 'bitti' AND o.kisi_id = $1))))
      ORDER BY g.plan_bitis, g.id
      LIMIT 500`,
    [kisiId, rolIdleri],
  );
}

export async function gorevOncekiYaz(db: Db, id: number, oncekiId: number): Promise<void> {
  await db.sorgu('UPDATE projeler_gorev SET onceki_gorev_id = $2 WHERE id = $1', [id, oncekiId]);
}

// --- 3269: görev şablonu ---

export interface SablonSatiri { id: number; ad: string; varsayilan: boolean; etkin: boolean; guncelleme: string | null; surum: number }
const SABLON_SECIMI = `SELECT id, ad, varsayilan, etkin, ${zamanMetni('COALESCE(guncelleme, olusturma)')} AS guncelleme, surum FROM projeler_gorev_sablonu`;
export function sablonlar(db: Db, yalnizEtkin: boolean): Promise<SablonSatiri[]> {
  return db.sorgu<SablonSatiri>(`${SABLON_SECIMI} WHERE etkin OR NOT $1 ORDER BY varsayilan DESC, lower(ad), id`, [yalnizEtkin]);
}
export function sablonGetir(db: Db, id: number): Promise<SablonSatiri | null> {
  return db.tek<SablonSatiri>(`${SABLON_SECIMI} WHERE id = $1`, [id]);
}
export function varsayilanSablon(db: Db): Promise<SablonSatiri | null> {
  return db.tek<SablonSatiri>(`${SABLON_SECIMI} WHERE varsayilan`);
}
export async function sablonVarMi(db: Db, id: number): Promise<boolean> {
  return (await db.tek('SELECT 1 AS var FROM projeler_gorev_sablonu WHERE id = $1', [id])) !== null;
}

export interface SablonKalemiSatiri {
  id: number; sablon_id: number; sira: number; ad: string; aciklama: string | null; asama: string | null; dayanak: 'baslangic' | 'termin' | 'sop' | 'ppap'; gun: number;
  sure_gun: number; yapan_rol_id: number | null; yapan_kisi_id: number | null; kontrol_rol_id: number | null; kontrol_kisi_id: number | null;
  yedek_kontrol_rol_id: number | null; yedek_kontrol_kisi_id: number | null; onceki_kalem_id: number | null; hazirlik_maddesi: string | null;
  kontrol_kosulu: 'her-zaman' | 'yeni-revize'; adimlar: string[]; kanit_zorunlu: boolean; emir_turleri: string[]; operasyon_tipleri: number[];
  kabul_gun: number | null; apqp_teslimat: string | null;
}
export function sablonKalemleri(db: Db, sablonIdleri: readonly number[]): Promise<SablonKalemiSatiri[]> {
  if (sablonIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<SablonKalemiSatiri>(
    `SELECT id, sablon_id, sira, ad, aciklama, asama, dayanak, gun, sure_gun, yapan_rol_id, yapan_kisi_id, kontrol_rol_id, kontrol_kisi_id,
            yedek_kontrol_rol_id, yedek_kontrol_kisi_id, onceki_kalem_id, hazirlik_maddesi, kontrol_kosulu, adimlar, kanit_zorunlu, emir_turleri, operasyon_tipleri,
            kabul_gun, apqp_teslimat
       FROM projeler_gorev_sablon_kalemi WHERE sablon_id = ANY($1::int[]) ORDER BY sablon_id, sira, id`,
    [sablonIdleri],
  );
}

export async function sablonEkle(db: Db, g: { ad: string; varsayilan: boolean; etkin: boolean }, kisiId: number): Promise<number> {
  const s = await db.tek<{ id: number }>(
    'INSERT INTO projeler_gorev_sablonu (ad, varsayilan, etkin, olusturan_id) VALUES ($1, $2, $3, $4) RETURNING id', [g.ad, g.varsayilan, g.etkin, kisiId],
  );
  if (s === null) throw new Error('Şablon eklenemedi');
  return s.id;
}
export function sablonGuncelle(
  db: Db, id: number, g: { ad: string; varsayilan: boolean; etkin: boolean }, surum: number, kisiId: number,
): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE projeler_gorev_sablonu SET ad = $2, varsayilan = $3, etkin = $4, guncelleyen_id = $5, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $6 RETURNING id`,
    [id, g.ad, g.varsayilan, g.etkin, kisiId, surum],
  );
}
// Yeni varsayılan seçilince eskisi kendiliğinden bırakılır (tek varsayılan dizini). Sürümü artar: düzenleyen eski formla yazamaz.
export async function varsayilaniBirak(db: Db, haricId: number | null, kisiId: number): Promise<void> {
  await db.sorgu(
    `UPDATE projeler_gorev_sablonu SET varsayilan = false, guncelleyen_id = $2, guncelleme = now(), surum = surum + 1
      WHERE varsayilan AND id IS DISTINCT FROM $1`,
    [haricId, kisiId],
  );
}
export async function sablonKalemleriniSil(db: Db, sablonId: number): Promise<void> {
  await db.sorgu('DELETE FROM projeler_gorev_sablon_kalemi WHERE sablon_id = $1', [sablonId]);
}
export interface KalemAlanlari {
  ad: string; aciklama: string | null; asama: string | null; dayanak: string; gun: number; sureGun: number; yapanRolId: number | null;
  yapanKisiId: number | null; kontrolRolId: number | null; kontrolKisiId: number | null; yedekKontrolRolId: number | null;
  yedekKontrolKisiId: number | null; hazirlikMaddesi: string | null; kontrolKosulu: string; adimlar: readonly string[]; kanitZorunlu: boolean;
  emirTurleri: readonly string[]; operasyonTipleri: readonly number[]; kabulGun: number | null; apqpTeslimat: string | null;
}
export async function sablonKalemiEkle(db: Db, sablonId: number, sira: number, k: KalemAlanlari, oncekiId: number | null): Promise<number> {
  const s = await db.tek<{ id: number }>(
    `INSERT INTO projeler_gorev_sablon_kalemi (sablon_id, sira, ad, aciklama, asama, dayanak, gun, sure_gun, yapan_rol_id, yapan_kisi_id, kontrol_rol_id,
                                               kontrol_kisi_id, yedek_kontrol_rol_id, yedek_kontrol_kisi_id, onceki_kalem_id, hazirlik_maddesi, kontrol_kosulu,
                                               adimlar, kanit_zorunlu, emir_turleri, operasyon_tipleri, kabul_gun, apqp_teslimat)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18::text[], $19, $20::text[], $21::int[], $22, $23) RETURNING id`,
    [sablonId, sira, k.ad, k.aciklama, k.asama, k.dayanak, k.gun, k.sureGun, k.yapanRolId, k.yapanKisiId, k.kontrolRolId, k.kontrolKisiId,
      k.yedekKontrolRolId, k.yedekKontrolKisiId, oncekiId, k.hazirlikMaddesi, k.kontrolKosulu, k.adimlar, k.kanitZorunlu, k.emirTurleri, k.operasyonTipleri, k.kabulGun,
      k.apqpTeslimat],
  );
  if (s === null) throw new Error('Şablon kalemi eklenemedi');
  return s.id;
}

export async function projeSablonuEkle(
  db: Db, projeId: number, sablonId: number, sablonSurum: number, kalemler: readonly unknown[], kisiId: number,
): Promise<void> {
  await db.sorgu(
    'INSERT INTO projeler_proje_sablonu (proje_id, sablon_id, sablon_surum, kalemler, kisi_id) VALUES ($1, $2, $3, $4::jsonb, $5)',
    [projeId, sablonId, sablonSurum, JSON.stringify(kalemler), kisiId],
  );
}

export async function bugun(db: Db): Promise<string> {
  const s = await db.tek<{ bugun: string }>('SELECT current_date::text AS bugun');
  if (s === null) throw new Error('Tarih okunamadı');
  return s.bugun;
}

// --- Hazırlık görevi (3396 a) ---

export interface HazirlikGoreviAlanlari extends GorevAlanlari { hazirlikMaddesi: string; emriId: number; isEmriId: number | null }
// Aynı emir, iş emri ve madde için iptal edilmemiş görev varsa eklenmez (tekil dizin): null döner.
export async function hazirlikGoreviEkle(db: Db, projeId: number, g: HazirlikGoreviAlanlari, kisiId: number): Promise<number | null> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO projeler_gorev (proje_id, kilometre_tasi_id, ad, aciklama, sorumlu_kisi_id, plan_baslangic, plan_bitis, onceki_gorev_id, olusturan_id,
                                 asama, yapan_rol_id, kontrol_kisi_id, kontrol_rol_id, yedek_kontrol_kisi_id, yedek_kontrol_rol_id,
                                 hazirlik_maddesi, hazirlik_emri_id, hazirlik_is_emri_id, kanit_zorunlu, ustlenilen_rol_id, kabul_son)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)
     ON CONFLICT (hazirlik_emri_id, (COALESCE(hazirlik_is_emri_id, 0)), hazirlik_maddesi)
       WHERE hazirlik_maddesi IS NOT NULL AND durum <> 'iptal' DO NOTHING
     RETURNING id`,
    [projeId, g.kilometreTasiId, g.ad, g.aciklama, g.sorumluKisiId, g.planBaslangic, g.planBitis, g.oncekiGorevId, kisiId,
      g.asama, g.yapanRolId, g.kontrolKisiId, g.kontrolRolId, g.yedekKontrolKisiId, g.yedekKontrolRolId, g.hazirlikMaddesi, g.emriId, g.isEmriId,
      g.kanitZorunlu ?? false, g.ustlenilenRolId ?? null, g.kabulSon ?? null],
  );
  return satir?.id ?? null;
}

// Projeye uygulanmış şablonların donmuş kalemleri (uygulama sırasıyla).
export async function uygulananKalemler(db: Db, projeId: number): Promise<unknown[]> {
  const satirlar = await db.sorgu<{ kalemler: unknown[] }>('SELECT kalemler FROM projeler_proje_sablonu WHERE proje_id = $1 ORDER BY id', [projeId]);
  return satirlar.flatMap((s) => s.kalemler);
}
// 3458: iş dağıtıldı sayılır: projeye şablon dağıtılmış ya da projede görev açılmış.
export async function dagitildiMi(db: Db, projeId: number): Promise<boolean> {
  return (await db.tek(
    `SELECT 1 AS var WHERE EXISTS (SELECT 1 FROM projeler_proje_sablonu WHERE proje_id = $1) OR EXISTS (SELECT 1 FROM projeler_gorev WHERE proje_id = $1)`,
    [projeId],
  )) !== null;
}
export function dagitilmamisProjeler(db: Db): Promise<{ id: number; kod: string; ad: string }[]> {
  return db.sorgu<{ id: number; kod: string; ad: string }>(
    `SELECT p.id, p.kod, p.ad FROM projeler_proje p
      WHERE p.durum = 'aktif'
        AND NOT EXISTS (SELECT 1 FROM projeler_proje_sablonu s WHERE s.proje_id = p.id)
        AND NOT EXISTS (SELECT 1 FROM projeler_gorev g WHERE g.proje_id = p.id)
      ORDER BY p.id DESC LIMIT 50`,
  );
}
export function dagitilanSablonlar(db: Db, projeId: number): Promise<{ sablon_id: number }[]> {
  return db.sorgu<{ sablon_id: number }>('SELECT DISTINCT sablon_id FROM projeler_proje_sablonu WHERE proje_id = $1', [projeId]);
}
export async function sablonUygulandiMi(db: Db, projeId: number, sablonId: number): Promise<boolean> {
  return (await db.tek('SELECT 1 AS var FROM projeler_proje_sablonu WHERE proje_id = $1 AND sablon_id = $2', [projeId, sablonId])) !== null;
}

export interface HazirlikGoreviSatiri {
  id: number; proje_id: number; ad: string; durum: string; hazirlik_maddesi: string; hazirlik_emri_id: number; hazirlik_is_emri_id: number | null;
  sorumlu_kisi_id: number | null; yapan_rol_id: number | null; kontrol_kisi_id: number | null; kontrol_rol_id: number | null;
  plan_bitis: string; ilerleme: number; onaylandi: boolean; surum: number; gecikme_gun: number | null; kademe: number | null;
}
export function hazirlikGorevleri(db: Db, emirIdleri: readonly number[]): Promise<HazirlikGoreviSatiri[]> {
  if (emirIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<HazirlikGoreviSatiri>(
    `SELECT id, proje_id, ad, durum, hazirlik_maddesi, hazirlik_emri_id, hazirlik_is_emri_id, sorumlu_kisi_id, yapan_rol_id, kontrol_kisi_id, kontrol_rol_id,
            plan_bitis::text AS plan_bitis, ilerleme, onaylandi, surum,
            CASE WHEN durum <> 'bitti' AND plan_bitis < current_date THEN current_date - plan_bitis END AS gecikme_gun,
            (SELECT max(k.kademe)::int FROM projeler_hazirlik_kademe k WHERE k.gorev_id = projeler_gorev.id) AS kademe
       FROM projeler_gorev WHERE hazirlik_emri_id = ANY($1::int[]) AND durum <> 'iptal' ORDER BY hazirlik_emri_id, hazirlik_is_emri_id NULLS FIRST, id`,
    [emirIdleri],
  );
}
export async function hazirlikGoreviVarMi(db: Db, emriId: number, isEmriId: number | null, madde: string): Promise<boolean> {
  return (await db.tek(
    `SELECT 1 AS var FROM projeler_gorev
      WHERE hazirlik_emri_id = $1 AND COALESCE(hazirlik_is_emri_id, 0) = COALESCE($2::int, 0) AND hazirlik_maddesi = $3 AND durum <> 'iptal'`,
    [emriId, isEmriId, madde],
  )) !== null;
}
// 3611: emirde maddenin iptal edilmemiş herhangi bir görevi (iş emri başına eski biçim dahil): yeni biçim bunun üstüne ikinci görev açmaz.
export async function hazirlikMaddesiGoreviVarMi(db: Db, emriId: number, madde: string): Promise<boolean> {
  return (await db.tek(
    `SELECT 1 AS var FROM projeler_gorev WHERE hazirlik_emri_id = $1 AND hazirlik_maddesi = $2 AND durum <> 'iptal' LIMIT 1`, [emriId, madde],
  )) !== null;
}
// Yeni biçimli görevin iş emri adımları: görevin başka adımı yoktur (adımlı kalem eski biçimde kalır), sıra iş emri sırasıdır.
export async function hazirlikAdimlariniEkle(db: Db, gorevId: number, adimlar: readonly { isEmriId: number; ad: string }[]): Promise<void> {
  if (adimlar.length === 0) return;
  await db.sorgu(
    `INSERT INTO projeler_gorev_adimi (gorev_id, sira, ad, hazirlik_is_emri_id)
     SELECT $1, s.sira, s.ad, s.is_emri_id FROM unnest($2::text[], $3::int[]) WITH ORDINALITY AS s(ad, is_emri_id, sira)
     ON CONFLICT (gorev_id, hazirlik_is_emri_id) WHERE hazirlik_is_emri_id IS NOT NULL DO NOTHING`,
    [gorevId, adimlar.map((a) => a.ad), adimlar.map((a) => a.isEmriId)],
  );
}
export interface HazirlikAdimSatiri { gorev_id: number; is_emri_id: number; yapildi: boolean }
export function hazirlikAdimlari(db: Db, gorevIdleri: readonly number[]): Promise<HazirlikAdimSatiri[]> {
  if (gorevIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<HazirlikAdimSatiri>(
    'SELECT gorev_id, hazirlik_is_emri_id AS is_emri_id, yapildi FROM projeler_gorev_adimi WHERE gorev_id = ANY($1::int[]) AND hazirlik_is_emri_id IS NOT NULL ORDER BY gorev_id, sira',
    [gorevIdleri],
  );
}
export async function hazirlikAdimiMi(db: Db, gorevId: number, adimId: number): Promise<boolean> {
  return (await db.tek('SELECT 1 AS var FROM projeler_gorev_adimi WHERE id = $2 AND gorev_id = $1 AND hazirlik_is_emri_id IS NOT NULL', [gorevId, adimId])) !== null;
}

// 3611 Risk K3: yeni biçimli (iş emirleri adım) görevler; sonradan eklenen iş emri bunlara adım olur.
export interface YeniBicimGorevi {
  id: number; proje_id: number; ad: string; durum: string; aciklama: string | null; sorumlu_kisi_id: number | null; plan_baslangic: string; plan_bitis: string;
  asama: string | null; yapan_rol_id: number | null; kontrol_kisi_id: number | null; kontrol_rol_id: number | null; yedek_kontrol_kisi_id: number | null;
  yedek_kontrol_rol_id: number | null; hazirlik_maddesi: string; kanit_zorunlu: boolean; ilerleme: number; adim_toplam: number; adim_yapilan: number;
}
export function yeniBicimGorevleri(db: Db, emriId: number): Promise<YeniBicimGorevi[]> {
  return db.sorgu<YeniBicimGorevi>(
    `SELECT g.id, g.proje_id, g.ad, g.durum, g.aciklama, g.sorumlu_kisi_id, g.plan_baslangic::text AS plan_baslangic, g.plan_bitis::text AS plan_bitis, g.asama,
            g.yapan_rol_id, g.kontrol_kisi_id, g.kontrol_rol_id, g.yedek_kontrol_kisi_id, g.yedek_kontrol_rol_id, g.hazirlik_maddesi, g.kanit_zorunlu, g.ilerleme,
            (SELECT count(*)::int FROM projeler_gorev_adimi a WHERE a.gorev_id = g.id) AS adim_toplam,
            (SELECT count(*) FILTER (WHERE a.yapildi)::int FROM projeler_gorev_adimi a WHERE a.gorev_id = g.id) AS adim_yapilan
       FROM projeler_gorev g
      WHERE g.hazirlik_emri_id = $1 AND g.hazirlik_is_emri_id IS NULL AND g.durum <> 'iptal'
        AND EXISTS (SELECT 1 FROM projeler_gorev_adimi a WHERE a.gorev_id = g.id AND a.hazirlik_is_emri_id IS NOT NULL)
      ORDER BY g.id`,
    [emriId],
  );
}
export async function hazirlikAdimiEkle(db: Db, gorevId: number, isEmriId: number, ad: string): Promise<boolean> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO projeler_gorev_adimi (gorev_id, sira, ad, hazirlik_is_emri_id)
     VALUES ($1, COALESCE((SELECT max(sira) FROM projeler_gorev_adimi WHERE gorev_id = $1), 0) + 1, $3, $2)
     ON CONFLICT (gorev_id, hazirlik_is_emri_id) WHERE hazirlik_is_emri_id IS NOT NULL DO NOTHING RETURNING id`,
    [gorevId, isEmriId, ad],
  );
  return satir !== null;
}

export function projeninHazirlikGorevleri(db: Db, projeId: number): Promise<HazirlikGoreviSatiri[]> {
  return db.sorgu<HazirlikGoreviSatiri>(
    `SELECT id, proje_id, ad, durum, hazirlik_maddesi, hazirlik_emri_id, hazirlik_is_emri_id, sorumlu_kisi_id, yapan_rol_id, kontrol_kisi_id, kontrol_rol_id,
            plan_bitis::text AS plan_bitis, ilerleme, onaylandi, surum,
            CASE WHEN durum <> 'bitti' AND plan_bitis < current_date THEN current_date - plan_bitis END AS gecikme_gun,
            (SELECT max(k.kademe)::int FROM projeler_hazirlik_kademe k WHERE k.gorev_id = projeler_gorev.id) AS kademe
       FROM projeler_gorev WHERE proje_id = $1 AND hazirlik_maddesi IS NOT NULL AND durum <> 'iptal'
      ORDER BY hazirlik_emri_id, hazirlik_is_emri_id NULLS FIRST, id`,
    [projeId],
  );
}
// Yalnız bitmemiş hazırlık görevi yeniden atanır; üstlenen kişi rol atanınca bırakılır.
export function hazirlikGoreviAta(
  db: Db, id: number, g: { sorumluKisiId: number | null; yapanRolId: number | null }, surum: number, kisiId: number,
): Promise<{ id: number; proje_id: number; surum: number } | null> {
  return db.tek(
    `UPDATE projeler_gorev SET sorumlu_kisi_id = $2, yapan_rol_id = $3, ustlenilen_rol_id = NULL, kabul_son = NULL, guncelleyen_id = $4, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $5 AND hazirlik_maddesi IS NOT NULL AND durum IN ('yapilacak', 'suruyor', 'bekliyor')
      RETURNING id, proje_id, surum`,
    [id, g.sorumluKisiId, g.yapanRolId, kisiId, surum],
  );
}
export function hazirlikGoreviDurumu(db: Db, id: number): Promise<{ proje_id: number | null; durum: string; hazirlik_maddesi: string | null } | null> {
  return db.tek('SELECT proje_id, durum, hazirlik_maddesi FROM projeler_gorev WHERE id = $1', [id]);
}

// --- Hazırlık kademesi (3396 a; motor ortak kademeli uyarıdadır, 3405) ---

// Açık (bitmemiş, kontrole düşmemiş) hazırlık görevleri, aktif projede.
export interface TakipGorevi {
  id: number; proje_id: number; ad: string; plan_bitis: string; sorumlu_kisi_id: number | null; yapan_rol_id: number | null;
  kontrol_kisi_id: number | null; kontrol_rol_id: number | null; yedek_kontrol_kisi_id: number | null; yedek_kontrol_rol_id: number | null;
  hazirlik_emri_id: number | null;
}
// 3405: hazırlık dışındaki açık proje görevleri (son günü olan, aktif projede); kademeli uyarının "Proje görevi" kaynağı.
export function takipProjeGorevleri(db: Db): Promise<TakipGorevi[]> {
  return db.sorgu<TakipGorevi>(
    `SELECT g.id, g.proje_id, g.ad, g.plan_bitis::text AS plan_bitis, g.sorumlu_kisi_id, g.yapan_rol_id, g.kontrol_kisi_id, g.kontrol_rol_id,
            g.yedek_kontrol_kisi_id, g.yedek_kontrol_rol_id, g.hazirlik_emri_id
       FROM projeler_gorev g JOIN projeler_proje p ON p.id = g.proje_id
      WHERE g.hazirlik_maddesi IS NULL AND g.plan_bitis IS NOT NULL AND g.durum IN ('yapilacak', 'suruyor', 'bekliyor') AND p.durum = 'aktif'
      ORDER BY g.id`,
  );
}
// 3588: kademeli uyarının "Proje bitişi" kaynağı: bitişi olan aktif projeler. Proje sorumlusu alanı yoktur; projeyi açan kişi kayıt sahibidir.
export interface TakipProjesi { id: number; kod: string; ad: string; bitis: string; olusturan_id: number }
export function takipProjeleri(db: Db): Promise<TakipProjesi[]> {
  return db.sorgu<TakipProjesi>(
    `SELECT id, kod, ad, bitis::text AS bitis, olusturan_id FROM projeler_proje WHERE durum = 'aktif' AND bitis IS NOT NULL ORDER BY id`,
  );
}
export function takipGorevleri(db: Db): Promise<TakipGorevi[]> {
  return db.sorgu<TakipGorevi>(
    `SELECT g.id, g.proje_id, g.ad, g.plan_bitis::text AS plan_bitis, g.sorumlu_kisi_id, g.yapan_rol_id, g.kontrol_kisi_id, g.kontrol_rol_id,
            g.yedek_kontrol_kisi_id, g.yedek_kontrol_rol_id, g.hazirlik_emri_id
       FROM projeler_gorev g JOIN projeler_proje p ON p.id = g.proje_id
      WHERE g.hazirlik_maddesi IS NOT NULL AND g.durum IN ('yapilacak', 'suruyor', 'bekliyor') AND p.durum = 'aktif'
      ORDER BY g.id`,
  );
}

// 3448: toplantı aksiyonundan açılan görev. Aksiyonu yalnız toplantılar tutar; burada yalnız bağ sütunu yazılır ve okunur.
export async function toplantiGorevEkle(
  db: Db, projeId: number | null, g: { aksiyonId: number; ad: string; sorumluKisiId: number; planBaslangic: string; planBitis: string }, kisiId: number,
): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO projeler_gorev (proje_id, ad, sorumlu_kisi_id, plan_baslangic, plan_bitis, olusturan_id, toplanti_aksiyon_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [projeId, g.ad, g.sorumluKisiId, g.planBaslangic, g.planBitis, kisiId, g.aksiyonId],
  );
  if (satir === null) throw new Error('Görev eklenemedi');
  return satir.id;
}
// İptal edilen görev bağ sayılmaz: aksiyon yeniden göreve çevrilebilir (tekil dizin de iptali dışarıda bırakır).
export function toplantiAksiyonGorevleri(db: Db, aksiyonIdler: readonly number[]): Promise<{ aksiyonId: number; id: number; durum: string; sorumluKisiId: number | null; projeId: number | null; kontrolKisiId: number | null; kontrolRolId: number | null }[]> {
  return db.sorgu(
    `SELECT toplanti_aksiyon_id AS "aksiyonId", id, durum, sorumlu_kisi_id AS "sorumluKisiId", proje_id AS "projeId", kontrol_kisi_id AS "kontrolKisiId", kontrol_rol_id AS "kontrolRolId" FROM projeler_gorev
      WHERE toplanti_aksiyon_id = ANY($1::int[]) AND durum <> 'iptal' ORDER BY id`,
    [aksiyonIdler],
  );
}

// 4967 PR-2: PFMEA aksiyonunun projesiz görevi.
interface PfmeaGorevYazimi { malzemeNo: number; ad: string; aciklama: string; sorumluKisiId: number; planBaslangic: string; planBitis: string }
export async function pfmeaGorevEkle(db: Db, g: PfmeaGorevYazimi, kisiId: number): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO projeler_gorev (ad, aciklama, sorumlu_kisi_id, plan_baslangic, plan_bitis, olusturan_id, pfmea_malzeme_no)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [g.ad, g.aciklama, g.sorumluKisiId, g.planBaslangic, g.planBitis, kisiId, g.malzemeNo],
  );
  if (satir === null) throw new Error('Görev eklenemedi');
  return satir.id;
}
// Başlangıç yalnız yeni bitiş onu geçince geri çekilir (plan bitişi başlangıçtan önce olamaz).
export async function pfmeaGorevYaz(db: Db, id: number, g: PfmeaGorevYazimi, kisiId: number): Promise<void> {
  await db.sorgu(
    `UPDATE projeler_gorev SET ad = $2, aciklama = $3, sorumlu_kisi_id = $4, plan_baslangic = LEAST(plan_baslangic, $5::date), plan_bitis = $5,
            guncelleyen_id = $6, guncelleme = now(), surum = surum + 1
      WHERE id = $1`,
    [id, g.ad, g.aciklama, g.sorumluKisiId, g.planBitis, kisiId],
  );
}
export async function gorevinToplantiAksiyonu(db: Db, gorevId: number): Promise<number | null> {
  return (await db.tek<{ aksiyonId: number | null }>('SELECT toplanti_aksiyon_id AS "aksiyonId" FROM projeler_gorev WHERE id = $1', [gorevId]))?.aksiyonId ?? null;
}
export function toplantiGoreviKilitli(db: Db, aksiyonId: number): Promise<GorevSatiri | null> {
  return db.tek<GorevSatiri>(`${GOREV_SECIMI} WHERE toplanti_aksiyon_id = $1 AND durum <> 'iptal' FOR UPDATE`, [aksiyonId]);
}

export function toplantiGoreviAc(db: Db, id: number, kisiId: number, ilerleme: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE projeler_gorev SET durum = 'suruyor', gercek_bitis = NULL, onaylandi = false, ilerleme = $3, guncelleyen_id = $2, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND durum = 'bitti' RETURNING id`,
    [id, kisiId, ilerleme],
  );
}

// --- 3458: görevin adımları ve notları ---

export interface AdimSatiri { id: number; gorev_id: number; sira: number; ad: string; yapildi: boolean; yapan_id: number | null; an: string | null }

export function adimlar(db: Db, gorevId: number): Promise<AdimSatiri[]> {
  return db.sorgu<AdimSatiri>(
    `SELECT id, gorev_id, sira, ad, yapildi, yapan_id, ${zamanMetni('an')} AS an FROM projeler_gorev_adimi WHERE gorev_id = $1 ORDER BY sira`,
    [gorevId],
  );
}

export async function adimSayilari(db: Db, gorevIdleri: readonly number[]): Promise<Map<number, { toplam: number; yapilan: number }>> {
  if (gorevIdleri.length === 0) return new Map();
  const satirlar = await db.sorgu<{ gorev_id: number; toplam: number; yapilan: number }>(
    `SELECT gorev_id, count(*)::int AS toplam, count(*) FILTER (WHERE yapildi)::int AS yapilan
       FROM projeler_gorev_adimi WHERE gorev_id = ANY($1::int[]) GROUP BY gorev_id`,
    [gorevIdleri],
  );
  return new Map(satirlar.map((s) => [s.gorev_id, { toplam: s.toplam, yapilan: s.yapilan }]));
}

export async function adimEkle(db: Db, gorevId: number, ad: string): Promise<void> {
  await db.sorgu(
    `INSERT INTO projeler_gorev_adimi (gorev_id, sira, ad)
     VALUES ($1, COALESCE((SELECT max(sira) FROM projeler_gorev_adimi WHERE gorev_id = $1), 0) + 1, $2)`,
    [gorevId, ad],
  );
}

// Şablondan açılan görevin adımları sırayla (görev yeni açıldığından sıra 1'den başlar).
export async function adimlariEkle(db: Db, gorevId: number, adlar: readonly string[]): Promise<void> {
  if (adlar.length === 0) return;
  await db.sorgu(
    'INSERT INTO projeler_gorev_adimi (gorev_id, sira, ad) SELECT $1, s.sira, s.ad FROM unnest($2::text[]) WITH ORDINALITY AS s(ad, sira)',
    [gorevId, adlar],
  );
}

export function adimIsaretle(db: Db, gorevId: number, adimId: number, yapildi: boolean, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE projeler_gorev_adimi
        SET yapildi = $3, yapan_id = CASE WHEN $3 THEN $4::int END, an = CASE WHEN $3 THEN now() END
      WHERE id = $2 AND gorev_id = $1 RETURNING id`,
    [gorevId, adimId, yapildi, kisiId],
  );
}

// Bitti denince işaretsiz adımlar bitirenin adına işaretlenir (Risk 3458 K1): biten görevin ilerlemesi 100'dür.
export async function acikAdimlariIsaretle(db: Db, gorevId: number, kisiId: number): Promise<void> {
  await db.sorgu('UPDATE projeler_gorev_adimi SET yapildi = true, yapan_id = $2, an = now() WHERE gorev_id = $1 AND NOT yapildi', [gorevId, kisiId]);
}

// "Bitti" geri alınınca yalnız o "bitti" ile işaretlenen adımlar açılır (ikisi aynı işlemde aynı anı alır); önceden yapılan adım kalır.
export async function bitinceIsaretlenenleriAc(db: Db, gorevId: number): Promise<void> {
  await db.sorgu(
    `UPDATE projeler_gorev_adimi SET yapildi = false, yapan_id = NULL, an = NULL
      WHERE gorev_id = $1 AND yapildi AND an = (SELECT o.an FROM projeler_gorev_olayi o WHERE o.gorev_id = $1 AND o.olay = 'bitti' ORDER BY o.id DESC LIMIT 1)`,
    [gorevId],
  );
}

export function adimSil(db: Db, gorevId: number, adimId: number): Promise<{ yapildi: boolean } | null> {
  return db.tek<{ yapildi: boolean }>(
    'DELETE FROM projeler_gorev_adimi WHERE id = $2 AND gorev_id = $1 AND NOT yapildi AND hazirlik_is_emri_id IS NULL RETURNING yapildi',
    [gorevId, adimId],
  );
}

export async function adimVarMi(db: Db, gorevId: number, adimId: number): Promise<boolean> {
  return (await db.tek('SELECT 1 AS var FROM projeler_gorev_adimi WHERE id = $2 AND gorev_id = $1', [gorevId, adimId])) !== null;
}

// Adım değişince ilerleme aynı işlemde yazılır ve sürüm artar: açık ekranlar eski sürümle görev yazamaz (Risk 3458 K1).
export async function ilerlemeYaz(db: Db, gorevId: number, ilerleme: number, kisiId: number): Promise<void> {
  await db.sorgu(
    'UPDATE projeler_gorev SET ilerleme = $2, guncelleyen_id = $3, guncelleme = now(), surum = surum + 1 WHERE id = $1',
    [gorevId, ilerleme, kisiId],
  );
}

export interface NotSatiri { id: number; kisi_id: number; metin: string; an: string }

export async function notlar(db: Db, gorevId: number): Promise<NotSatiri[]> {
  return (await db.sorgu<{ id: string; kisi_id: number; metin: string; an: string }>(
    `SELECT id, kisi_id, metin, ${zamanMetni('an')} AS an FROM projeler_gorev_notu WHERE gorev_id = $1 ORDER BY id`,
    [gorevId],
  )).map((n) => ({ ...n, id: Number(n.id) }));
}

export async function notEkle(db: Db, gorevId: number, kisiId: number, metin: string): Promise<void> {
  await db.sorgu('INSERT INTO projeler_gorev_notu (gorev_id, kisi_id, metin) VALUES ($1, $2, $3)', [gorevId, kisiId, metin]);
}

// 3642: "Bu emirde gerekmez" defteri. Geçerli hâl (emir, madde) başına son satırdır; yalnız eklenir.
export interface GerekmezSatiri { emri_id: number; madde: string; gerekce: string; kisi_id: number; an: string }
export function hazirlikGerekmezleri(db: Db, emirIdleri: readonly number[]): Promise<GerekmezSatiri[]> {
  if (emirIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<GerekmezSatiri>(
    `SELECT emri_id, madde, gerekce, kisi_id, ${zamanMetni('an')} AS an
       FROM (SELECT DISTINCT ON (emri_id, madde) emri_id, madde, olay, gerekce, kisi_id, an FROM projeler_hazirlik_gerekmez
              WHERE emri_id = ANY($1::int[]) ORDER BY emri_id, madde, id DESC) son
      WHERE olay = 'isaretle' ORDER BY emri_id, madde`,
    [[...emirIdleri]],
  );
}
// Aynı (emir, madde) için işaret ve kaldırma sıralı yazılır: kilit iki eşzamanlı yazmanın arka arkaya çift satır bırakmasını önler.
export async function hazirlikGerekmezKilitle(db: Db, emriId: number, madde: string): Promise<void> {
  await islemKilidiAl(db, `projeler.hazirlik-gerekmez:${madde}`, emriId);
}
export async function hazirlikGerekmezYaz(db: Db, emriId: number, madde: string, olay: 'isaretle' | 'kaldir', kisiId: number, gerekce: string | null): Promise<void> {
  await db.sorgu('INSERT INTO projeler_hazirlik_gerekmez (emri_id, madde, olay, kisi_id, gerekce) VALUES ($1, $2, $3, $4, $5)', [emriId, madde, olay, kisiId, gerekce]);
}
// Emirde maddenin iptal edilmemiş bütün görevleri (iş emri başına eski biçim dahil); satırlar kilitlenir.
export function emirMaddesininGorevleri(db: Db, emriId: number, madde: string): Promise<{ id: number; durum: string }[]> {
  return db.sorgu<{ id: number; durum: string }>(
    "SELECT id, durum FROM projeler_gorev WHERE hazirlik_emri_id = $1 AND hazirlik_maddesi = $2 AND durum <> 'iptal' ORDER BY id FOR UPDATE", [emriId, madde],
  );
}
// İşaretleyen görevin son değiştireni olur (sistem kapanışından farkı: kişi yazılır).
export function hazirlikGoreviniGerekmezKapat(db: Db, id: number, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE projeler_gorev SET durum = 'iptal', guncelleyen_id = $2, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND hazirlik_maddesi IS NOT NULL AND durum IN ('yapilacak', 'suruyor', 'bekliyor') RETURNING id`,
    [id, kisiId],
  );
}

// --- 3845 dilim 3: APQP kaydı ---
export interface ApqpSatiri {
  proje_id: number; seviye: number; durdu: boolean; psw_durumu: string | null; acan_id: number; acilis: string; surum: number;
  sop_tarihi: string | null; ppap_sunum_tarihi: string | null;
}
const APQP_SECIMI = `SELECT proje_id, seviye, durdu, psw_durumu, acan_id, ${zamanMetni('acilis')} AS acilis, surum, sop_tarihi, ppap_sunum_tarihi
  FROM projeler_apqp`;

export function apqpGetir(db: Db, projeId: number): Promise<ApqpSatiri | null> {
  return db.tek<ApqpSatiri>(`${APQP_SECIMI} WHERE proje_id = $1`, [projeId]);
}

// 4205 D4: şablon tarihinin SOP/PPAP dayanağı; APQP yoksa ikisi de null.
export async function apqpTarihleri(db: Db, projeId: number): Promise<{ sop: string | null; ppap: string | null }> {
  const a = await db.tek<{ sop: string | null; ppap: string | null }>(
    'SELECT sop_tarihi AS sop, ppap_sunum_tarihi AS ppap FROM projeler_apqp WHERE proje_id = $1', [projeId]);
  return a ?? { sop: null, ppap: null };
}

export async function apqpEkle(db: Db, projeId: number, seviye: number, kisiId: number): Promise<boolean> {
  const satir = await db.tek<{ proje_id: number }>(
    'INSERT INTO projeler_apqp (proje_id, seviye, acan_id) VALUES ($1, $2, $3) ON CONFLICT (proje_id) DO NOTHING RETURNING proje_id',
    [projeId, seviye, kisiId],
  );
  return satir !== null;
}

export function apqpSeviyeYaz(db: Db, projeId: number, seviye: number, surum: number, kisiId: number): Promise<{ surum: number } | null> {
  return db.tek<{ surum: number }>(
    `UPDATE projeler_apqp SET seviye = $2, guncelleyen_id = $4, guncelleme = now(), surum = surum + 1
      WHERE proje_id = $1 AND surum = $3 RETURNING surum`,
    [projeId, seviye, surum, kisiId],
  );
}

export function apqpPswYaz(db: Db, projeId: number, durum: string | null, surum: number, kisiId: number): Promise<{ surum: number } | null> {
  return db.tek<{ surum: number }>(
    `UPDATE projeler_apqp SET psw_durumu = $2, guncelleyen_id = $4, guncelleme = now(), surum = surum + 1
      WHERE proje_id = $1 AND surum = $3 RETURNING surum`,
    [projeId, durum, surum, kisiId],
  );
}

// Sürümü az önce artırılmış (satırı kilitli) kayıtta çağrılır; sürümü yeniden artırmaz.
export async function apqpDurumYaz(db: Db, projeId: number, durdu: boolean): Promise<void> {
  await db.sorgu('UPDATE projeler_apqp SET durdu = $2 WHERE proje_id = $1', [projeId, durdu]);
}

// 4205 D1: künye. Sürümü az önce artırılmış (satırı kilitli) kayıtta çağrılır.
export async function kunyeTarihleriYaz(db: Db, projeId: number, sop: string | null, ppap: string | null): Promise<void> {
  await db.sorgu('UPDATE projeler_apqp SET sop_tarihi = $2, ppap_sunum_tarihi = $3 WHERE proje_id = $1', [projeId, sop, ppap]);
}

export interface EkipSatiri { alan: 'tasarim' | 'uretim' | 'planlama' | 'kalite' | 'satin-alma'; kisi_id: number; lider: boolean }
const EKIP_SIRASI = "array_position(ARRAY['tasarim', 'uretim', 'planlama', 'kalite', 'satin-alma'], alan)";
export function apqpEkibi(db: Db, projeId: number): Promise<EkipSatiri[]> {
  return db.sorgu<EkipSatiri>(
    `SELECT alan, kisi_id, lider FROM projeler_apqp_ekip WHERE proje_id = $1 ORDER BY lider DESC, ${EKIP_SIRASI}, kisi_id`, [projeId],
  );
}

export async function apqpEkibiYaz(db: Db, projeId: number, ekip: readonly { alan: string; kisiId: number; lider: boolean }[]): Promise<void> {
  await db.sorgu('DELETE FROM projeler_apqp_ekip WHERE proje_id = $1', [projeId]);
  if (ekip.length === 0) return;
  await db.sorgu(
    `INSERT INTO projeler_apqp_ekip (proje_id, alan, kisi_id, lider)
     SELECT $1, u.alan, u.kisi_id, u.lider FROM unnest($2::text[], $3::int[], $4::boolean[]) AS u(alan, kisi_id, lider)`,
    [projeId, ekip.map((u) => u.alan), ekip.map((u) => u.kisiId), ekip.map((u) => u.lider)],
  );
}

// 4205 D2: projenin APQP satırına bağlı açık görevleri (iptal edilmiş görev satırdan düşer).
export function apqpGorevleri(db: Db, projeId: number): Promise<GorevSatiri[]> {
  return db.sorgu<GorevSatiri>(`${GOREV_SECIMI} WHERE proje_id = $1 AND apqp_teslimat IS NOT NULL AND durum <> 'iptal' ORDER BY id`, [projeId]);
}

// 4205 D2: belge no, revizyon ve risk notu görevin işleyicisince yazılır (görev satırı kilitliyken); görevin sürümü artar.
export async function gorevApqpKanitYaz(
  db: Db, id: number, g: { kanitNo: string | null; kanitRev: string | null; riskNotu: string | null }, kisiId: number,
): Promise<void> {
  await db.sorgu(
    `UPDATE projeler_gorev SET kanit_no = $2, kanit_rev = $3, risk_notu = $4, guncelleyen_id = $5, guncelleme = now(), surum = surum + 1
      WHERE id = $1`,
    [id, g.kanitNo, g.kanitRev, g.riskNotu, kisiId],
  );
}

export async function apqpVarMi(db: Db, projeId: number): Promise<boolean> {
  return (await db.tek<{ v: number }>('SELECT 1 AS v FROM projeler_apqp WHERE proje_id = $1', [projeId])) !== null;
}

export interface KapiSatiri {
  id: number; faz: number; karar: 'gec' | 'sartli' | 'dur'; aciklama: string | null; karar_veren_id: number; karar_an: string;
  yeniden_acan_id: number | null; yeniden_acma_gerekcesi: string | null; yeniden_acma_an: string | null; acik_sartla_gecildi: boolean;
}
export function kapilar(db: Db, projeId: number): Promise<KapiSatiri[]> {
  return db.sorgu<KapiSatiri>(
    `SELECT id, faz, karar, aciklama, karar_veren_id, ${zamanMetni('karar_an')} AS karar_an, yeniden_acan_id, yeniden_acma_gerekcesi,
            ${zamanMetni('yeniden_acma_an')} AS yeniden_acma_an, acik_sartla_gecildi
       FROM projeler_apqp_kapi WHERE proje_id = $1 ORDER BY faz, id`,
    [projeId],
  );
}

export async function kapiEkle(
  db: Db, projeId: number, faz: number, karar: string, aciklama: string | null, kisiId: number, acikSartlaGecildi = false,
): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO projeler_apqp_kapi (proje_id, faz, karar, aciklama, karar_veren_id, acik_sartla_gecildi)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [projeId, faz, karar, aciklama, kisiId, acikSartlaGecildi],
  );
  if (satir === null) throw new Error('Kapı kararı eklenemedi');
  return satir.id;
}

export async function kapiSartlariEkle(
  db: Db, kapiId: number, sartlar: readonly { metin: string; sorumluKisiId: number; sonGun: string }[],
): Promise<void> {
  if (sartlar.length === 0) return;
  await db.sorgu(
    `INSERT INTO projeler_apqp_kapi_sarti (kapi_id, sira, metin, sorumlu_id, son_gun)
     SELECT $1, s.sira, s.metin, s.sorumlu, s.son_gun
       FROM unnest($2::text[], $3::int[], $4::date[]) WITH ORDINALITY AS s (metin, sorumlu, son_gun, sira)`,
    [kapiId, sartlar.map((s) => s.metin), sartlar.map((s) => s.sorumluKisiId), sartlar.map((s) => s.sonGun)],
  );
}

export async function kapiYenidenAc(db: Db, projeId: number, faz: number, gerekce: string, kisiId: number): Promise<KapiSatiri['karar'] | null> {
  const satir = await db.tek<{ karar: KapiSatiri['karar'] }>(
    `UPDATE projeler_apqp_kapi SET yeniden_acan_id = $4, yeniden_acma_gerekcesi = $3, yeniden_acma_an = now()
      WHERE proje_id = $1 AND faz = $2 AND yeniden_acma_an IS NULL RETURNING karar`,
    [projeId, faz, gerekce, kisiId],
  );
  return satir?.karar ?? null;
}

export interface KapiSartiSatiri {
  id: number; kapi_id: number; sira: number; metin: string; sorumlu_id: number; son_gun: string; durum: 'acik' | 'tamam';
  kapatan_id: number | null; kapanis_an: string | null; kapanis_aciklama: string | null;
}
const SART_SUTUNLARI = `s.id, s.kapi_id, s.sira, s.metin, s.sorumlu_id, s.son_gun::text AS son_gun, s.durum, s.kapatan_id,
            ${zamanMetni('s.kapanis_an')} AS kapanis_an, s.kapanis_aciklama`;
export function kapiSartlari(db: Db, projeId: number): Promise<KapiSartiSatiri[]> {
  return db.sorgu<KapiSartiSatiri>(
    `SELECT ${SART_SUTUNLARI}
       FROM projeler_apqp_kapi_sarti s JOIN projeler_apqp_kapi k ON k.id = s.kapi_id
      WHERE k.proje_id = $1 ORDER BY s.kapi_id, s.sira`,
    [projeId],
  );
}

// 4025: geçerli (yeniden açılmamış) kapının şartı, satır kilitli okunur: aynı şarta eşzamanlı ikinci kapatma bekler ve durumu görür.
export function gecerliKapiSarti(db: Db, projeId: number, faz: number, sira: number): Promise<KapiSartiSatiri | null> {
  return db.tek<KapiSartiSatiri>(
    `SELECT ${SART_SUTUNLARI}
       FROM projeler_apqp_kapi_sarti s JOIN projeler_apqp_kapi k ON k.id = s.kapi_id
      WHERE k.proje_id = $1 AND k.faz = $2 AND k.yeniden_acma_an IS NULL AND s.sira = $3
        FOR UPDATE OF s`,
    [projeId, faz, sira],
  );
}

export async function sartDurumYaz(
  db: Db, sartId: number, eylem: 'kapat' | 'geri-ac', aciklama: string | null, kisiId: number,
): Promise<void> {
  await (eylem === 'kapat'
    ? db.sorgu(
      `UPDATE projeler_apqp_kapi_sarti SET durum = 'tamam', kapatan_id = $2, kapanis_an = now(), kapanis_aciklama = $3
        WHERE id = $1 AND durum = 'acik'`,
      [sartId, kisiId, aciklama],
    )
    : db.sorgu(
      `UPDATE projeler_apqp_kapi_sarti SET durum = 'acik', kapatan_id = NULL, kapanis_an = NULL, kapanis_aciklama = NULL
        WHERE id = $1 AND durum = 'tamam'`,
      [sartId],
    ));
  await db.sorgu(
    'INSERT INTO projeler_apqp_kapi_sarti_hareketi (sart_id, eylem, aciklama, kisi_id) VALUES ($1, $2, $3, $4)',
    [sartId, eylem, aciklama, kisiId],
  );
}

// 4025 A4, A5: aktif projelerde geçerli kapının açık şartları; kişi verilirse yalnız onun sorumlu olduğu şartlar.
export interface AcikSartSatiri {
  id: number; proje_id: number; proje_kod: string; faz: number; sira: number; metin: string; sorumlu_id: number; son_gun: string;
}
export function acikKapiSartlari(db: Db, sorumluId: number | null): Promise<AcikSartSatiri[]> {
  return db.sorgu<AcikSartSatiri>(
    `SELECT s.id, k.proje_id, p.kod AS proje_kod, k.faz, s.sira, s.metin, s.sorumlu_id, s.son_gun::text AS son_gun
       FROM projeler_apqp_kapi_sarti s
       JOIN projeler_apqp_kapi k ON k.id = s.kapi_id AND k.yeniden_acma_an IS NULL
       JOIN projeler_proje p ON p.id = k.proje_id AND p.durum = 'aktif'
      WHERE s.durum = 'acik' AND ($1::int IS NULL OR s.sorumlu_id = $1)
      ORDER BY s.son_gun, s.id`,
    [sorumluId],
  );
}

export interface PpapOgeSatiri { oge: number; durum: 'bekliyor' | 'tamam' | 'gerekmez'; aciklama: string | null; guncelleyen_id: number; guncelleme: string }
export function ppapOgeleri(db: Db, projeId: number): Promise<PpapOgeSatiri[]> {
  return db.sorgu<PpapOgeSatiri>(
    `SELECT oge, durum, aciklama, guncelleyen_id, ${zamanMetni('guncelleme')} AS guncelleme
       FROM projeler_apqp_ppap_oge WHERE proje_id = $1 ORDER BY oge`,
    [projeId],
  );
}

export async function ppapOgeYaz(
  db: Db, projeId: number, oge: number, g: { durum: string; aciklama: string | null }, kisiId: number,
): Promise<void> {
  await db.sorgu(
    `INSERT INTO projeler_apqp_ppap_oge (proje_id, oge, durum, aciklama, guncelleyen_id) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (proje_id, oge) DO UPDATE SET durum = EXCLUDED.durum, aciklama = EXCLUDED.aciklama,
       guncelleyen_id = EXCLUDED.guncelleyen_id, guncelleme = now()`,
    [projeId, oge, g.durum, g.aciklama, kisiId],
  );
}

// Öğe yazması APQP kaydının sürümünü artırır: iki kişi aynı dosyayı aynı anda yazarsa geç kalan 409 alır.
export function apqpSurumArtir(db: Db, projeId: number, surum: number, kisiId: number): Promise<{ surum: number } | null> {
  return db.tek<{ surum: number }>(
    `UPDATE projeler_apqp SET guncelleyen_id = $3, guncelleme = now(), surum = surum + 1
      WHERE proje_id = $1 AND surum = $2 RETURNING surum`,
    [projeId, surum, kisiId],
  );
}

// Kapı kararı Kilometre taşlarındaki aynı kapının taşını kapatır (3845 a madde 9): taş adı "Kapı N" ya da "Kapı N · ...".
const KAPI_TASI_KOSULU = `proje_id = $1 AND etkin AND gercek_tarih IS NULL AND (ad = 'Kapı ' || $2::int OR starts_with(ad, 'Kapı ' || $2::int || ' ·'))`;

export async function acikKapiTaslari(db: Db, projeId: number): Promise<number[]> {
  const satirlar = await db.sorgu<{ faz: number }>(
    `SELECT f AS faz FROM generate_series(1, 5) AS f
      WHERE EXISTS (SELECT 1 FROM projeler_kilometre_tasi
                     WHERE proje_id = $1 AND etkin AND gercek_tarih IS NULL AND (ad = 'Kapı ' || f OR starts_with(ad, 'Kapı ' || f || ' ·')))
      ORDER BY f`,
    [projeId],
  );
  return satirlar.map((r) => r.faz);
}

export async function kapiTasiniKapat(db: Db, projeId: number, faz: number, kisiId: number): Promise<void> {
  await db.sorgu(
    `UPDATE projeler_kilometre_tasi SET gercek_tarih = current_date, guncelleyen_id = $3, guncelleme = now(), surum = surum + 1
      WHERE ${KAPI_TASI_KOSULU}`,
    [projeId, faz, kisiId],
  );
}

// 4141: kabul süresi dolan görevler (kişi son günü geçirdi, hâlâ başlatmadı) rolün havuzuna döner. Kilitli satır atlanır; bir sonraki
// turda yeniden denenir. Dönen satır olay ve bildirim içindir.
export function kabulSuresiDolanlar(db: Db): Promise<{ id: number; proje_id: number | null; kisi_id: number; rol_id: number }[]> {
  return db.sorgu(
    `WITH dolan AS (
       SELECT id, sorumlu_kisi_id, ustlenilen_rol_id FROM projeler_gorev
        WHERE kabul_son < current_date AND durum = 'yapilacak' AND sorumlu_kisi_id IS NOT NULL AND ustlenilen_rol_id IS NOT NULL
        ORDER BY id LIMIT 500 FOR UPDATE SKIP LOCKED)
     UPDATE projeler_gorev g SET sorumlu_kisi_id = NULL, yapan_rol_id = d.ustlenilen_rol_id, ustlenilen_rol_id = NULL, kabul_son = NULL,
            guncelleyen_id = NULL, guncelleme = now(), surum = g.surum + 1
       FROM dolan d WHERE g.id = d.id
     RETURNING g.id, g.proje_id, d.sorumlu_kisi_id AS kisi_id, d.ustlenilen_rol_id AS rol_id`,
  );
}

// ---- 4612 a: teklif ve siparişin müşteri projesi ----

export interface SatisProjesiSatiri {
  id: number; kod: string; ad: string; firma_id: number | null; kategori: ProjeKategorisi; durum: ProjeDurumu; arsiv: boolean;
}
const SATIS_PROJESI = 'SELECT id, kod, ad, firma_id, kategori, durum, arsiv FROM projeler_proje';

// kilitle: yazmada seçilen proje denetimle kayıt arasında arşivlenemez (FOR SHARE; arşivleme FOR UPDATE ile bekler, Risk D2 not 2).
// Okuma işlemi salt okunur olduğundan kilitsiz okur.
export function satisProjeleriniGetir(db: Db, idler: readonly number[], kilitle = false): Promise<SatisProjesiSatiri[]> {
  return db.sorgu<SatisProjesiSatiri>(`${SATIS_PROJESI} WHERE id = ANY($1::int[]) ORDER BY id${kilitle ? ' FOR SHARE' : ''}`, [idler]);
}

// Seçicide yalnız müşterinin açık, arşivde olmayan müşteri projeleri; yeniden eskiye.
export function musteriProjeleriniGetir(db: Db, firmaId: number): Promise<SatisProjesiSatiri[]> {
  return db.sorgu<SatisProjesiSatiri>(
    `${SATIS_PROJESI} WHERE firma_id = $1 AND kategori = 'PRJ' AND durum = 'aktif' AND NOT arsiv ORDER BY id DESC LIMIT 200`, [firmaId],
  );
}

export function projeAdiYaz(db: Db, id: number, ad: string, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE projeler_proje SET ad = $2, guncelleyen_id = $3, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND ad IS DISTINCT FROM $2 RETURNING id`, [id, ad, kisiId],
  );
}

// Arşiv kararı satır kilidi altında verilir; bağ denetimi ile yazma arasında başka işlem projeye bağ ekleyemez.
// İç kayıt (görev, statü kaydı, kilometre taşı, APQP) emek sayılır: böyle proje arşive gitmez (Risk D2 not 1).
export function projeKilitleArsivIcin(db: Db, id: number): Promise<{ siparis_id: number | null; arsiv: boolean; siparis_bagi: boolean; ic_kayit: boolean } | null> {
  return db.tek(
    `SELECT p.siparis_id, p.arsiv, EXISTS (SELECT 1 FROM projeler_proje_siparis ps WHERE ps.proje_id = p.id) AS "siparis_bagi",
            (EXISTS (SELECT 1 FROM projeler_gorev g WHERE g.proje_id = p.id) OR EXISTS (SELECT 1 FROM projeler_statu_kaydi k WHERE k.proje_id = p.id)
             OR EXISTS (SELECT 1 FROM projeler_kilometre_tasi m WHERE m.proje_id = p.id) OR EXISTS (SELECT 1 FROM projeler_apqp a WHERE a.proje_id = p.id)) AS "ic_kayit"
       FROM projeler_proje p WHERE p.id = $1 FOR UPDATE`, [id],
  );
}

export async function projeArsivle(db: Db, id: number, kisiId: number): Promise<void> {
  await db.sorgu('UPDATE projeler_proje SET arsiv = true, guncelleyen_id = $2, guncelleme = now(), surum = surum + 1 WHERE id = $1 AND NOT arsiv', [id, kisiId]);
}

// 4612 a (D3c): arşivdeki proje sürümüyle geri alınır; arşivde değilse ya da sürüm eskiyse satır dönmez.
export function projeArsivdenCikar(db: Db, id: number, surum: number, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    'UPDATE projeler_proje SET arsiv = false, guncelleyen_id = $3, guncelleme = now(), surum = surum + 1 WHERE id = $1 AND arsiv AND surum = $2 RETURNING id',
    [id, surum, kisiId],
  );
}
