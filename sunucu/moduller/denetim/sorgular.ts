import type { Db } from '#cekirdek/db.ts';
import { siralamaSql } from '#cekirdek/liste.ts';
import type { Dilim, SiralamaIstegi, SiralamaTanimi } from '#cekirdek/liste.ts';
import type { DenetimGirdisi } from '#cekirdek/uc.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { KayitIziHam } from '../kisiler/disari.ts';

const json = (deger: unknown): string | null => (deger === undefined ? null : JSON.stringify(deger));

export async function denetimEkle(db: Db, girdi: DenetimGirdisi): Promise<void> {
  await db.sorgu(
    'INSERT INTO denetim_kaydi (kisi_id, yontem, yol, parametre, govde, modul, yetki) VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7)',
    [girdi.kisiId, girdi.yontem, girdi.yol, json(girdi.parametre), json(girdi.govde), girdi.modul ?? null, girdi.yetki ?? null],
  );
}

export interface KayitSuzgeci {
  kisi: number | null;
  baslangic: string | null;
  bitis: string | null;
  yontem: string | null;
  yol: string | null;
  // Yolun içinde geçen parça için ILIKE kalıbı (kaçışlı, `kurallar.icerenKalibi`).
  yolKalibi: string | null;
  modul: string | null;
}

// Gün sınırı veritabanı oturumunun saat dilimindedir; bitiş günü dahildir.
const SUZGEC = `FROM denetim_kaydi d
  WHERE ($1::int IS NULL OR d.kisi_id = $1)
    AND ($2::date IS NULL OR d.zaman >= $2::date)
    AND ($3::date IS NULL OR d.zaman < $3::date + 1)
    AND ($4::text IS NULL OR d.yontem = $4)
    AND ($5::text IS NULL OR d.yol = $5)
    AND ($6::text IS NULL OR d.modul = ANY(string_to_array($6, ',')))
    AND ($7::text IS NULL OR d.yol ILIKE $7 ESCAPE '\\')`;

// `ust` verilirse sayım o kadar satırda kesilir: büyük tabloda tam sayım bütün tabloyu okur.
function saymaSorgusu(suzgec: string, degerler: unknown[], ust: number | undefined): [string, unknown[]] {
  if (ust === undefined) return [`SELECT count(*)::int AS toplam ${suzgec}`, degerler];
  return [`SELECT count(*)::int AS toplam FROM (SELECT 1 ${suzgec} LIMIT $${String(degerler.length + 1)}) x`, [...degerler, ust]];
}

// Defter büyüktür: yalnız dizinli zaman sütunu, iki yönde.
const ZAMAN_SIRALAMASI: SiralamaTanimi<'zaman'> = { sutunlar: { zaman: 'd.zaman' }, ikincil: 'd.id', varsayilan: { sutun: 'd.zaman', yon: 'azalan' } };
const suzgecDegerleri = (s: KayitSuzgeci) => [s.kisi, s.baslangic, s.bitis, s.yontem, s.yol, s.modul, s.yolKalibi];

export async function kayitSay(db: Db, s: KayitSuzgeci, ust?: number): Promise<number> {
  return (await db.tek<{ toplam: number }>(...saymaSorgusu(SUZGEC, suzgecDegerleri(s), ust)))?.toplam ?? 0;
}

export interface KayitSatiriHam {
  id: number;
  zaman: string;
  kisi_id: number | null;
  yontem: string;
  yol: string;
  modul: string | null;
  yetki: string | null;
  parametre: unknown;
}

// Gövde bu sorguda seçilmez: liste onu hiçbir yoldan taşımaz.
export function kayitlar(db: Db, s: KayitSuzgeci, siralama: SiralamaIstegi<'zaman'>, dilim: Dilim): Promise<KayitSatiriHam[]> {
  return db.sorgu<KayitSatiriHam>(
    `SELECT d.id, ${zamanMetni('d.zaman')} AS zaman, d.kisi_id, d.yontem, d.yol, d.modul, d.yetki, d.parametre ${SUZGEC}
      ORDER BY ${siralamaSql(ZAMAN_SIRALAMASI, siralama)} LIMIT $8 OFFSET $9`,
    [...suzgecDegerleri(s), dilim.sinir, dilim.atla],
  );
}

// Kişi dizini (kisi_id, zaman) iki tabloda da vardır; boş kişi atlanır.
const farkliKisiler = (tablo: 'denetim_kaydi' | 'denetim_degisiklik') => `WITH RECURSIVE k(kisi_id) AS (
    (SELECT kisi_id FROM ${tablo} WHERE kisi_id IS NOT NULL ORDER BY kisi_id LIMIT 1)
    UNION ALL
    SELECT (SELECT d.kisi_id FROM ${tablo} d WHERE d.kisi_id > k.kisi_id ORDER BY d.kisi_id LIMIT 1) FROM k WHERE k.kisi_id IS NOT NULL
  ) SELECT kisi_id FROM k WHERE kisi_id IS NOT NULL`;

// Süzgeç listeleri farklı değerleri dizin üzerinde atlayarak okur (değer başına tek dizin adımı); DISTINCT tabloyu
// baştan sona tarıyordu ve süre kayıt sayısıyla büyüyordu.
export async function kayitliKisiler(db: Db): Promise<number[]> {
  return (await db.sorgu<{ kisi_id: number }>(farkliKisiler('denetim_kaydi'))).map((s) => s.kisi_id);
}

// 8 Ekim öncesi satırlarda modül boştur (göç 20261008082740); süzgeç yalnız dolu olanları sunar.
export async function kayitliModuller(db: Db): Promise<string[]> {
  return (await db.sorgu<{ modul: string }>(
    `WITH RECURSIVE m(modul) AS (
       (SELECT modul FROM denetim_kaydi WHERE modul IS NOT NULL ORDER BY modul LIMIT 1)
       UNION ALL
       SELECT (SELECT d.modul FROM denetim_kaydi d WHERE d.modul > m.modul ORDER BY d.modul LIMIT 1) FROM m WHERE m.modul IS NOT NULL
     ) SELECT modul FROM m WHERE modul IS NOT NULL ORDER BY modul`,
  )).map((s) => s.modul);
}

export function kayitliKomutlar(db: Db): Promise<{ yontem: string; yol: string }[]> {
  return db.sorgu<{ yontem: string; yol: string }>(
    `WITH RECURSIVE k(yol, yontem) AS (
       (SELECT yol, yontem FROM denetim_kaydi ORDER BY yol, yontem LIMIT 1)
       UNION ALL
       SELECT s.yol, s.yontem FROM k CROSS JOIN LATERAL (
         SELECT d.yol, d.yontem FROM denetim_kaydi d WHERE (d.yol, d.yontem) > (k.yol, k.yontem) ORDER BY d.yol, d.yontem LIMIT 1) s
     ) SELECT yontem, yol FROM k ORDER BY yol, yontem`,
  );
}

export function kayitIcerigi(db: Db, id: number): Promise<{ id: number; parametre: unknown; govde: unknown } | null> {
  return db.tek<{ id: number; parametre: unknown; govde: unknown }>('SELECT id, parametre, govde FROM denetim_kaydi WHERE id = $1', [id]);
}

export interface DenetimDurumuSatiri { yazilir: boolean; degismez: boolean; sonKayit: string | null }

// Uygulama kullanıcısı ekleyebiliyor mu; değiştirme ve boşaltma tetikleyicileri etkin mi; son kaydın zamanı (zaman dizini).
export async function denetimDurumu(db: Db): Promise<DenetimDurumuSatiri> {
  const satir = await db.tek<DenetimDurumuSatiri>(
    `SELECT has_table_privilege(current_user, 'denetim_kaydi', 'INSERT') AS yazilir,
            (SELECT count(*) FROM pg_trigger WHERE tgrelid = 'denetim_kaydi'::regclass AND tgenabled <> 'D'
                AND tgname IN ('denetim_kaydi_degismez', 'denetim_kaydi_bosaltilmaz')) = 2 AS degismez,
            (SELECT ${zamanMetni('max(zaman)')} FROM denetim_kaydi) AS "sonKayit"`,
  );
  return satir ?? { yazilir: false, degismez: false, sonKayit: null };
}

export interface DegisiklikSuzgeci {
  kisi: number | null;
  baslangic: string | null;
  bitis: string | null;
  tablo: string | null;
  kayitlar: readonly { tablo: string; anahtar: Record<string, unknown> }[] | null;
}

// Kayıt çifti tablo eşitliği ve anahtar kapsamasıyla eşleşir; tablo dizini önce daraltır.
const DEGISIKLIK_SUZGECI = `FROM denetim_degisiklik d
  WHERE ($1::int IS NULL OR d.kisi_id = $1)
    AND ($2::date IS NULL OR d.zaman >= $2::date)
    AND ($3::date IS NULL OR d.zaman < $3::date + 1)
    AND ($4::text IS NULL OR d.tablo = $4)
    AND ($5::jsonb IS NULL OR EXISTS (
      SELECT 1 FROM jsonb_array_elements($5::jsonb) k WHERE d.tablo = k ->> 'tablo' AND d.anahtar @> (k -> 'anahtar')))`;

const degisiklikSuzgecDegerleri = (s: DegisiklikSuzgeci) => [s.kisi, s.baslangic, s.bitis, s.tablo, s.kayitlar === null ? null : JSON.stringify(s.kayitlar)];

export async function degisiklikSay(db: Db, s: DegisiklikSuzgeci, ust?: number): Promise<number> {
  return (await db.tek<{ toplam: number }>(...saymaSorgusu(DEGISIKLIK_SUZGECI, degisiklikSuzgecDegerleri(s), ust)))?.toplam ?? 0;
}

export interface DegisiklikSatiriHam {
  id: number;
  zaman: string;
  kisi_id: number | null;
  tablo: string;
  anahtar: Record<string, number | string | boolean>;
  islem: 'ekle' | 'guncelle' | 'sil';
  alan_adlari: string[];
}

// Değerler bu sorguda seçilmez: liste yalnız alan adlarını taşır.
export function degisiklikler(db: Db, s: DegisiklikSuzgeci, siralama: SiralamaIstegi<'zaman'>, dilim: Dilim): Promise<DegisiklikSatiriHam[]> {
  return db.sorgu<DegisiklikSatiriHam>(
    `SELECT d.id, ${zamanMetni('d.zaman')} AS zaman, d.kisi_id, d.tablo, d.anahtar, d.islem,
            ARRAY(SELECT k FROM jsonb_object_keys(d.alanlar) AS k ORDER BY k) AS alan_adlari ${DEGISIKLIK_SUZGECI}
      ORDER BY ${siralamaSql(ZAMAN_SIRALAMASI, siralama)} LIMIT $6 OFFSET $7`,
    [...degisiklikSuzgecDegerleri(s), dilim.sinir, dilim.atla],
  );
}

export async function degisiklikKisileri(db: Db): Promise<number[]> {
  return (await db.sorgu<{ kisi_id: number }>(farkliKisiler('denetim_degisiklik'))).map((s) => s.kisi_id);
}

export async function degisiklikTablolari(db: Db): Promise<string[]> {
  return (await db.sorgu<{ tablo: string }>(
    `WITH RECURSIVE t(tablo) AS (
       (SELECT tablo FROM denetim_degisiklik ORDER BY tablo LIMIT 1)
       UNION ALL
       SELECT (SELECT d.tablo FROM denetim_degisiklik d WHERE d.tablo > t.tablo ORDER BY d.tablo LIMIT 1) FROM t WHERE t.tablo IS NOT NULL
     ) SELECT tablo FROM t WHERE tablo IS NOT NULL ORDER BY tablo`,
  )).map((s) => s.tablo);
}

export function degisiklikIcerigi(db: Db, id: number): Promise<{ id: number; alanlar: Record<string, { eski?: unknown; yeni?: unknown }> } | null> {
  return db.tek<{ id: number; alanlar: Record<string, { eski?: unknown; yeni?: unknown }> }>(
    'SELECT id, alanlar FROM denetim_degisiklik WHERE id = $1', [id],
  );
}

export interface AkisSatiriHam {
  id: number;
  zaman: string;
  kisi_id: number | null;
  tablo: string;
  anahtar: Record<string, number | string | boolean>;
  islem: 'ekle' | 'guncelle' | 'sil';
  alanlar: Record<string, { eski?: unknown; yeni?: unknown }>;
}

// Değişiklik akışı (1962): verilen tablolarda bir andan bu yana, en yeni önce. Tablo dizini (tablo, zaman DESC) daraltır; önceki
// sayfanın son kimliği verilirse ondan eskiler gelir.
export function akisSatirlari(
  db: Db, s: { tablolar: readonly string[]; baslangic: string; onceId: number | null; sinir: number },
): Promise<AkisSatiriHam[]> {
  return db.sorgu<AkisSatiriHam>(
    `SELECT d.id, ${zamanMetni('d.zaman')} AS zaman, d.kisi_id, d.tablo, d.anahtar, d.islem, d.alanlar
       FROM denetim_degisiklik d
      WHERE d.tablo = ANY($1::text[]) AND d.zaman >= $2::timestamptz AND ($3::bigint IS NULL OR d.id < $3)
      ORDER BY d.zaman DESC, d.id DESC LIMIT $4`,
    [[...s.tablolar], s.baslangic, s.onceId, s.sinir],
  );
}

// Listelerin "Açan / düzenleyen" sütunu (5047), anahtarların sırasıyla. Anahtar tam eşitlikle aranır: dizin (tablo, anahtar, zaman, id)
// yalnız böyle kullanılır. Açan SON eklemedir: aynı anahtarla silinip yeniden açılan kayıtta öncekiler eski kaydındır; düzenleme ondan
// sonraki güncellemedir. Bütün değişen alanları `sayilmayan` içinde olan güncelleme düzenleme sayılmaz.
export function defterIzleri(
  db: Db, s: { tablo: string; anahtarlar: readonly Record<string, number | string>[]; sayilmayan: readonly string[] },
): Promise<KayitIziHam[]> {
  return db.sorgu<KayitIziHam>(
    `SELECT e.kisi_id AS "acanId", ${zamanMetni('e.zaman')} AS acilis, g.kisi_id AS "duzenleyenId", ${zamanMetni('g.zaman')} AS duzenleme
       FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY k(anahtar, sira)
       LEFT JOIN LATERAL (
         SELECT d.kisi_id, d.zaman, d.id FROM denetim_degisiklik d
          WHERE d.tablo = $1 AND d.anahtar = k.anahtar AND d.islem = 'ekle' ORDER BY d.zaman DESC, d.id DESC LIMIT 1
       ) e ON true
       LEFT JOIN LATERAL (
         SELECT d.kisi_id, d.zaman FROM denetim_degisiklik d
          WHERE d.tablo = $1 AND d.anahtar = k.anahtar AND d.islem = 'guncelle' AND (e.id IS NULL OR d.id > e.id)
            AND EXISTS (SELECT 1 FROM jsonb_object_keys(d.alanlar) AS a WHERE split_part(a, '.', 1) <> ALL ($3::text[]))
          ORDER BY d.zaman DESC, d.id DESC LIMIT 1
       ) g ON true
      ORDER BY k.sira`,
    [s.tablo, JSON.stringify(s.anahtarlar), [...s.sayilmayan]],
  );
}

// Aşağıdaki üç okuma `defterIzleri` ile aynı tanımı bütün tabloda arar (sayılmayan alan yok): kaydın son ekleme ya da güncelleme satırı
// güncellemeyse düzenleyen onu yapandır. Kişiden başlayan sorgu yalnız o kişilerin dokunduğu kayıtlara bakar.
export async function sonDuzenlenenler(db: Db, tablo: string, kisiler: readonly number[]): Promise<Record<string, number | string>[]> {
  return (await db.sorgu<{ anahtar: Record<string, number | string> }>(
    `SELECT a.anahtar
       FROM (SELECT DISTINCT d.anahtar FROM denetim_degisiklik d WHERE d.kisi_id = ANY($2::int[]) AND d.tablo = $1 AND d.islem = 'guncelle') a
      CROSS JOIN LATERAL (
        SELECT d.kisi_id, d.islem FROM denetim_degisiklik d
         WHERE d.tablo = $1 AND d.anahtar = a.anahtar AND d.islem IN ('ekle', 'guncelle') ORDER BY d.zaman DESC, d.id DESC LIMIT 1
      ) s
      WHERE s.islem = 'guncelle' AND s.kisi_id = ANY($2::int[])`,
    [tablo, [...kisiler]],
  )).map((s) => s.anahtar);
}

export function sonDuzenleyenler(db: Db, tablo: string): Promise<{ anahtar: Record<string, number | string>; duzenleyenId: number | null }[]> {
  return db.sorgu(
    `SELECT DISTINCT ON (d.anahtar) d.anahtar, CASE d.islem WHEN 'guncelle' THEN d.kisi_id END AS "duzenleyenId"
       FROM denetim_degisiklik d WHERE d.tablo = $1 AND d.islem IN ('ekle', 'guncelle') ORDER BY d.anahtar, d.zaman DESC, d.id DESC`,
    [tablo],
  );
}

export async function defterdeOlmayanlar(db: Db, tablo: string, anahtarlar: readonly Record<string, number | string>[]): Promise<Record<string, number | string>[]> {
  return (await db.sorgu<{ anahtar: Record<string, number | string> }>(
    `SELECT k.anahtar FROM jsonb_array_elements($2::jsonb) k(anahtar)
      WHERE NOT EXISTS (SELECT 1 FROM denetim_degisiklik d WHERE d.tablo = $1 AND d.anahtar = k.anahtar AND d.islem IN ('ekle', 'guncelle'))`,
    [tablo, JSON.stringify(anahtarlar)],
  )).map((s) => s.anahtar);
}

// 2158-4 a: sınırlı hesabın okuma kaydı. Parametre ve sorgu yazılmadan önce `kurallar.okumaIzi` ile süzülmüştür.
export async function okumaEkle(
  db: Db, satir: { kisiId: number; modul: string | null; yol: string; parametre: unknown; sorgu: unknown },
): Promise<void> {
  await db.sorgu(
    'INSERT INTO okuma_kaydi (kisi_id, modul, yol, parametre, sorgu) VALUES ($1, $2, $3, $4::jsonb, $5::jsonb)',
    [satir.kisiId, satir.modul, satir.yol, json(satir.parametre ?? undefined), json(satir.sorgu ?? undefined)],
  );
}

export interface OkumaSuzgeci {
  kisi: number | null;
  baslangic: string | null;
  bitis: string | null;
  modul: string | null;
}

const OKUMA_SUZGECI = `FROM okuma_kaydi o
  WHERE ($1::int IS NULL OR o.kisi_id = $1)
    AND ($2::date IS NULL OR o.zaman >= $2::date)
    AND ($3::date IS NULL OR o.zaman < $3::date + 1)
    AND ($4::text IS NULL OR o.modul = $4)`;

const okumaDegerleri = (s: OkumaSuzgeci) => [s.kisi, s.baslangic, s.bitis, s.modul];

export async function okumaSay(db: Db, s: OkumaSuzgeci, ust?: number): Promise<number> {
  return (await db.tek<{ toplam: number }>(...saymaSorgusu(OKUMA_SUZGECI, okumaDegerleri(s), ust)))?.toplam ?? 0;
}

export interface OkumaSatiriHam {
  id: number;
  zaman: string;
  kisi_id: number;
  modul: string | null;
  yol: string;
  parametre: unknown;
  sorgu: unknown;
}

export function okumalar(db: Db, s: OkumaSuzgeci, dilim: Dilim): Promise<OkumaSatiriHam[]> {
  return db.sorgu<OkumaSatiriHam>(
    `SELECT o.id, ${zamanMetni('o.zaman')} AS zaman, o.kisi_id, o.modul, o.yol, o.parametre, o.sorgu ${OKUMA_SUZGECI}
      ORDER BY o.zaman DESC, o.id DESC LIMIT $5 OFFSET $6`,
    [...okumaDegerleri(s), dilim.sinir, dilim.atla],
  );
}

// Saklama süresi dolan satırlar; tetik süresi dolmamış satırın silinmesini ayrıca reddeder.
export async function eskiOkumalariSil(db: Db, gun: number): Promise<number> {
  const satirlar = await db.sorgu<{ id: number }>(
    'DELETE FROM okuma_kaydi WHERE zaman < now() - make_interval(days => $1) RETURNING id', [gun],
  );
  return satirlar.length;
}

// 3689-2: bir komutun belli bir kaydı için yazılmış denetim satırları (yol kalıbı ve parametre içerimiyle), yeniden eskiye.
export function komutKayitlari(
  db: Db, s: { yol: string; parametre: Record<string, unknown>; sinir: number },
): Promise<{ id: number; zaman: string; kisiId: number | null; govde: unknown }[]> {
  return db.sorgu(
    `SELECT d.id::int AS id, ${zamanMetni('d.zaman')} AS zaman, d.kisi_id AS "kisiId", d.govde
       FROM denetim_kaydi d WHERE d.yol = $1 AND d.yontem = 'POST' AND d.parametre @> $2::jsonb
      ORDER BY d.zaman DESC, d.id DESC LIMIT $3`,
    [s.yol, JSON.stringify(s.parametre), s.sinir],
  );
}

// 5522: bir komutun son günlerdeki denetim satırları (yalnız gövde ve son bir günde olup olmadığı).
export const komutGovdeleri = (db: Db, s: { yol: string; gun: number }): Promise<{ govde: unknown; sonGun: boolean }[]> => db.sorgu(
  `SELECT d.govde, d.zaman >= now() - interval '1 day' AS "sonGun" FROM denetim_kaydi d
    WHERE d.yol = $1 AND d.yontem = 'POST' AND d.zaman >= now() - make_interval(days => $2) ORDER BY d.id`, [s.yol, s.gun]);
