import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { FihristSirasi, GecmisOlayi, VerilenDuzey } from '#paylasilan/sozlesme/ortak-dosyalar.ts';

export interface KlasorSatiri {
  id: number;
  ustId: number | null;
  ad: string;
  ozelYetki: boolean;
  surum: number;
  dosyaSayisi: number;
  kaynakTur: string | null;
  kaynakId: number | null;
  arsiv: boolean;
}

// Ağacın tamamı tek sorguda: yetki her istekte bütün zincirden çözülür (klasör sayısı yüzlerle sınırlı, VARSAYIM).
export function klasorleriOku(db: Db): Promise<KlasorSatiri[]> {
  return db.sorgu<KlasorSatiri>(
    `SELECT k.id, k.ust_id AS "ustId", k.ad, k.ozel_yetki AS "ozelYetki", k.surum, k.kaynak_tur AS "kaynakTur", k.kaynak_id AS "kaynakId", k.arsiv,
            (SELECT count(*)::int FROM ortak_dosyalar_dosya d WHERE d.klasor_id = k.id AND NOT d.arsiv) AS "dosyaSayisi"
       FROM ortak_dosyalar_klasor k ORDER BY k.id`,
  );
}

export function yetkileriOku(db: Db): Promise<{ klasorId: number; rolId: number; duzey: VerilenDuzey }[]> {
  return db.sorgu('SELECT klasor_id AS "klasorId", rol_id AS "rolId", duzey FROM ortak_dosyalar_yetki ORDER BY klasor_id, rol_id');
}

export function klasorKilitle(db: Db, id: number): Promise<{ id: number } | null> {
  return db.tek('SELECT id FROM ortak_dosyalar_klasor WHERE id = $1 FOR UPDATE', [id]);
}

export async function klasorEkle(
  db: Db,
  k: {
    ustId: number | null; ad: string; adAnahtari: string; ozelYetki: boolean; kisiId: number;
    kaynakTur?: string | null; kaynakId?: number | null; kaynakAnahtar?: string | null; topluIs?: string | null;
  },
): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO ortak_dosyalar_klasor (ust_id, ad, ad_anahtari, ozel_yetki, olusturan_kisi_id, kaynak_tur, kaynak_id, kaynak_anahtar, toplu_is)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [k.ustId, k.ad, k.adAnahtari, k.ozelYetki, k.kisiId, k.kaynakTur ?? null, k.kaynakId ?? null, k.kaynakAnahtar ?? null, k.topluIs ?? null],
  );
  if (satir === null) throw new Error('Klasör eklenemedi.');
  return satir.id;
}

export function yetkiYaz(db: Db, id: number, surum: number, ozelYetki: boolean, kisiId: number): Promise<{ id: number } | null> {
  return db.tek(
    `UPDATE ortak_dosyalar_klasor SET ozel_yetki = $3, yetki_degistiren_kisi_id = $4, yetki_degisme_zamani = now(), surum = surum + 1
      WHERE id = $1 AND surum = $2 RETURNING id`,
    [id, surum, ozelYetki, kisiId],
  );
}

export async function klasorVarMi(db: Db, id: number): Promise<boolean> {
  return (await db.tek('SELECT 1 FROM ortak_dosyalar_klasor WHERE id = $1', [id])) !== null;
}

export async function yetkiSatirlariniYaz(db: Db, klasorId: number, satirlar: readonly { rolId: number; duzey: VerilenDuzey }[]): Promise<void> {
  await db.sorgu('DELETE FROM ortak_dosyalar_yetki WHERE klasor_id = $1', [klasorId]);
  if (satirlar.length === 0) return;
  await db.sorgu(
    `INSERT INTO ortak_dosyalar_yetki (klasor_id, rol_id, duzey)
     SELECT $1, r, d FROM unnest($2::int[], $3::text[]) AS t(r, d)`,
    [klasorId, satirlar.map((s) => s.rolId), satirlar.map((s) => s.duzey)],
  );
}

export interface DosyaSatiri {
  id: number;
  klasorId: number;
  ad: string;
  arsiv: boolean;
  surum: number;
  surumSirasi: number;
  surumId: number;
  ozet: string;
  boyut: number;
  yukleyenId: number;
  zaman: string;
  firmaId: number | null;
  projeId: number | null;
  belgeTuruId: number | null;
}

// Son sürüm yanal birleşimle; boyut bigint'tir, 200 MB tek dosya sınırı sayıya sığar.
const DOSYA_SECIMI = `SELECT d.id, d.klasor_id AS "klasorId", d.ad, d.arsiv, d.surum, s.sira AS "surumSirasi", s.id AS "surumId", s.ozet,
         s.boyut::int8::float8 AS boyut, s.yukleyen_kisi_id AS "yukleyenId", ${zamanMetni('s.zaman')} AS zaman,
         d.firma_id AS "firmaId", d.proje_id AS "projeId", d.belge_turu_id AS "belgeTuruId"
    FROM ortak_dosyalar_dosya d
    JOIN LATERAL (SELECT * FROM ortak_dosyalar_surum s WHERE s.dosya_id = d.id ORDER BY s.sira DESC LIMIT 1) s ON true`;

export function klasorDosyalari(db: Db, klasorId: number, ara: string | null): Promise<DosyaSatiri[]> {
  return db.sorgu<DosyaSatiri>(
    `${DOSYA_SECIMI} WHERE d.klasor_id = $1 AND NOT d.arsiv AND ($2::text IS NULL OR strpos(d.ad_anahtari, $2) > 0) ORDER BY d.ad_anahtari, d.id`,
    [klasorId, ara],
  );
}

// Görünür klasörlerdeki son yüklenen sürümler (Son eklenenler).
export function sonDosyalar(
  db: Db, klasorIdleri: readonly number[], ara: string | null, sinir: number, suzgec: { firmaId: number | null; projeId: number | null },
): Promise<DosyaSatiri[]> {
  return db.sorgu<DosyaSatiri>(
    `${DOSYA_SECIMI} WHERE d.klasor_id = ANY($1::int[]) AND NOT d.arsiv AND ($2::text IS NULL OR strpos(d.ad_anahtari, $2) > 0)
        AND ($4::int IS NULL OR d.firma_id = $4) AND ($5::int IS NULL OR d.proje_id = $5)
      ORDER BY s.zaman DESC, d.id DESC LIMIT $3`,
    [[...klasorIdleri], ara, sinir, suzgec.firmaId, suzgec.projeId],
  );
}

// Fihrist (kart 5362). `gorunen` kişinin gördüğü klasörlerdir ve her sorguya girer: süzme burada, sayım ve sayfalamadan önce yapılır.
// Kelime dosya adında ya da klasörün yolunda geçmelidir; yolu uyan klasörler kelimeyle birlikte gelir.
export interface FihristSuzgeci {
  gorunen: readonly number[];
  kelimeler: readonly { kelime: string; klasorler: readonly number[] }[];
  bicim: { uzantilar: readonly string[]; icinde: boolean } | null;
}
const SADE_AD = 'public.arama_sade(d.ad_anahtari)';
function fihristKosulu(f: FihristSuzgeci): { kosul: string; degerler: unknown[] } {
  const degerler: unknown[] = [[...f.gorunen]];
  const yer = (d: unknown): string => `$${degerler.push(d)}`;
  const kelimeler = f.kelimeler.map((k) => ` AND (strpos(${SADE_AD}, ${yer(k.kelime)}::text) > 0 OR d.klasor_id = ANY(${yer([...k.klasorler])}::int[]))`);
  const bicim = f.bicim === null ? ''
    : ` AND (COALESCE(substring(${SADE_AD} FROM '\\.([^.]+)$'), '') = ANY(${yer([...f.bicim.uzantilar])}::text[])) = ${yer(f.bicim.icinde)}::boolean`;
  return { kosul: `d.klasor_id = ANY($1::int[]) AND NOT d.arsiv${kelimeler.join('')}${bicim}`, degerler };
}
const SON_SURUM = 'JOIN LATERAL (SELECT * FROM ortak_dosyalar_surum s WHERE s.dosya_id = d.id ORDER BY s.sira DESC LIMIT 1) s ON true';

export function fihristSayimi(db: Db, f: FihristSuzgeci): Promise<{ klasorId: number; dosya: number; son: string }[]> {
  const { kosul, degerler } = fihristKosulu(f);
  return db.sorgu(
    `SELECT d.klasor_id AS "klasorId", count(*)::int AS dosya, ${zamanMetni('max(s.zaman)')} AS son
       FROM ortak_dosyalar_dosya d ${SON_SURUM} WHERE ${kosul} GROUP BY d.klasor_id`,
    degerler,
  );
}

export interface FihristDosyaSatiri { id: number; klasorId: number; ad: string; surumSirasi: number; boyut: number; yukleyenId: number; zaman: string }
const FIHRIST_SECIMI = `d.id, d.klasor_id AS "klasorId", d.ad, s.sira AS "surumSirasi", s.boyut::int8::float8 AS boyut, s.yukleyen_kisi_id AS "yukleyenId",
         ${zamanMetni('s.zaman')} AS zaman`;

// Açılan klasörlerin dosyaları. Toplam sınır klasörlere sırayla dağıtılır (önce her klasörün ilk dosyaları): satırı olan klasör cevapta boş
// kalmaz ve `toplam` hep okunur.
export function fihristDosyalari(
  db: Db, f: FihristSuzgeci, klasorIdleri: readonly number[], sinir: { klasor: number; toplam: number },
): Promise<(FihristDosyaSatiri & { toplam: number })[]> {
  const { kosul, degerler } = fihristKosulu(f);
  const n = degerler.length;
  return db.sorgu(
    `WITH uyan AS (
       SELECT d.*, count(*) OVER (PARTITION BY d.klasor_id)::int AS toplam,
              row_number() OVER (PARTITION BY d.klasor_id ORDER BY d.ad COLLATE public.tr, d.id) AS ic_sira
         FROM ortak_dosyalar_dosya d WHERE ${kosul} AND d.klasor_id = ANY($${n + 1}::int[])
     ), d AS (
       SELECT * FROM uyan WHERE ic_sira <= $${n + 2} ORDER BY ic_sira, klasor_id LIMIT $${n + 3}
     )
     SELECT ${FIHRIST_SECIMI}, d.toplam FROM d ${SON_SURUM} ORDER BY d.klasor_id, d.ic_sira`,
    [...degerler, [...klasorIdleri], sinir.klasor, sinir.toplam],
  );
}

export async function fihristToplami(db: Db, f: FihristSuzgeci): Promise<number> {
  const { kosul, degerler } = fihristKosulu(f);
  return (await db.tek<{ n: number }>(`SELECT count(*)::int AS n FROM ortak_dosyalar_dosya d WHERE ${kosul}`, degerler))?.n ?? 0;
}

const FIHRIST_SIRA_SUTUNU: Readonly<Record<FihristSirasi, string>> = { ad: 'd.ad COLLATE public.tr', boyut: 's.boyut', tarih: 's.zaman' };
// İkinci anahtar kimliktir: aynı ad, boyut ya da zamanda sayfa geçişinde dosya atlanmaz.
export function fihristListesi(
  db: Db, f: FihristSuzgeci, sira: { alan: FihristSirasi; azalan: boolean }, dilim: { atla: number; al: number },
): Promise<FihristDosyaSatiri[]> {
  const { kosul, degerler } = fihristKosulu(f);
  const yon = sira.azalan ? 'DESC' : 'ASC';
  return db.sorgu(
    `SELECT ${FIHRIST_SECIMI} FROM ortak_dosyalar_dosya d ${SON_SURUM} WHERE ${kosul}
      ORDER BY ${FIHRIST_SIRA_SUTUNU[sira.alan]} ${yon}, d.id ${yon} OFFSET $${degerler.length + 1} LIMIT $${degerler.length + 2}`,
    [...degerler, dilim.atla, dilim.al],
  );
}

export function arsivDosyalari(db: Db, klasorIdleri: readonly number[], onayBekleyen: boolean): Promise<DosyaSatiri[]> {
  return db.sorgu<DosyaSatiri>(
    `${DOSYA_SECIMI} WHERE d.klasor_id = ANY($1::int[]) AND d.arsiv
        AND (NOT $2::boolean OR EXISTS (SELECT 1 FROM ortak_dosyalar_silme i WHERE i.dosya_id = d.id AND i.durum = 'acik'))
      ORDER BY d.arsiv_zamani DESC, d.id DESC`,
    [[...klasorIdleri], onayBekleyen],
  );
}

export async function arsivSayisi(db: Db, klasorIdleri: readonly number[]): Promise<number> {
  const s = await db.tek<{ n: number }>('SELECT count(*)::int AS n FROM ortak_dosyalar_dosya WHERE arsiv AND klasor_id = ANY($1::int[])', [[...klasorIdleri]]);
  return s?.n ?? 0;
}

export function dosyaOku(db: Db, klasorId: number, dosyaId: number): Promise<DosyaSatiri | null> {
  return db.tek<DosyaSatiri>(`${DOSYA_SECIMI} WHERE d.id = $1 AND d.klasor_id = $2`, [dosyaId, klasorId]);
}

// Aynı adlı etkin dosya; yeni sürüm eklenirken satır kilitlenir (aynı anda iki yükleme aynı sırayı almasın).
export function etkinDosyaKilitle(db: Db, klasorId: number, adAnahtari: string): Promise<{ id: number } | null> {
  return db.tek('SELECT id FROM ortak_dosyalar_dosya WHERE klasor_id = $1 AND ad_anahtari = $2 AND NOT arsiv FOR UPDATE', [klasorId, adAnahtari]);
}

export function etkinDosya(db: Db, klasorId: number, adAnahtari: string): Promise<{ id: number } | null> {
  return db.tek('SELECT id FROM ortak_dosyalar_dosya WHERE klasor_id = $1 AND ad_anahtari = $2 AND NOT arsiv', [klasorId, adAnahtari]);
}

// 4517: etkin dosyanın son sürümünün içerik özeti (aynı içerik ikinci kez yazılmasın).
export function sonSurumOzeti(db: Db, dosyaId: number): Promise<{ ozet: string } | null> {
  return db.tek('SELECT ozet FROM ortak_dosyalar_surum WHERE dosya_id = $1 ORDER BY sira DESC LIMIT 1', [dosyaId]);
}

export async function dosyaEkle(
  db: Db, d: { klasorId: number; ad: string; adAnahtari: string; firmaId: number | null; projeId: number | null },
): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    'INSERT INTO ortak_dosyalar_dosya (klasor_id, ad, ad_anahtari, firma_id, proje_id) VALUES ($1, $2, $3, $4, $5) RETURNING id',
    [d.klasorId, d.ad, d.adAnahtari, d.firmaId, d.projeId],
  );
  if (satir === null) throw new Error('Dosya eklenemedi.');
  return satir.id;
}

export async function surumEkle(db: Db, s: { dosyaId: number; ozet: string; boyut: number; kisiId: number }): Promise<{ id: number; sira: number }> {
  const satir = await db.tek<{ id: number; sira: number }>(
    `INSERT INTO ortak_dosyalar_surum (dosya_id, sira, ozet, boyut, yukleyen_kisi_id)
     SELECT $1, COALESCE(max(sira), 0) + 1, $2, $3, $4 FROM ortak_dosyalar_surum WHERE dosya_id = $1
     RETURNING id, sira`,
    [s.dosyaId, s.ozet, s.boyut, s.kisiId],
  );
  if (satir === null) throw new Error('Sürüm eklenemedi.');
  return satir;
}

export function dosyaSurumunuArtir(db: Db, dosyaId: number): Promise<unknown> {
  return db.sorgu('UPDATE ortak_dosyalar_dosya SET surum = surum + 1 WHERE id = $1', [dosyaId]);
}

export function arsivYaz(db: Db, dosyaId: number, surum: number, arsiv: boolean, kisiId: number): Promise<{ id: number } | null> {
  return db.tek(
    arsiv
      ? `UPDATE ortak_dosyalar_dosya SET arsiv = true, arsiv_kisi_id = $3, arsiv_zamani = now(), surum = surum + 1
          WHERE id = $1 AND surum = $2 AND NOT arsiv RETURNING id`
      : `UPDATE ortak_dosyalar_dosya SET arsiv = false, geri_alan_kisi_id = $3, geri_alma_zamani = now(), surum = surum + 1
          WHERE id = $1 AND surum = $2 AND arsiv RETURNING id`,
    [dosyaId, surum, kisiId],
  );
}

export function surumleriOku(db: Db, dosyaId: number): Promise<{ id: number; sira: number; ozet: string; boyut: number; yukleyenId: number; zaman: string }[]> {
  return db.sorgu(
    `SELECT id, sira, ozet, boyut::int8::float8 AS boyut, yukleyen_kisi_id AS "yukleyenId", ${zamanMetni('zaman')} AS zaman
       FROM ortak_dosyalar_surum WHERE dosya_id = $1 ORDER BY sira DESC`,
    [dosyaId],
  );
}

export function surumOku(db: Db, dosyaId: number, sira: number): Promise<{ id: number; ozet: string } | null> {
  return db.tek('SELECT id, ozet FROM ortak_dosyalar_surum WHERE dosya_id = $1 AND sira = $2', [dosyaId, sira]);
}

export interface GecmisHam {
  olay: GecmisOlayi;
  kisiId: number | null;
  zaman: string;
  dosyaAdi: string | null;
  surumSirasi: number | null;
}

// Geçmiş, modülün kendi kayıtlarındaki kişi ve zamandan kurulur (ayrı tarihçe tablosu yok, ADR 0008). Arşiv, yetki ve belge bilgisinde yalnız son
// olay görünür; indirme ve önceki değişiklikler denetim kaydındadır, Geçmiş'e Aşama 2'de gelir (UYUM-BORCU).
export function gecmisOku(db: Db, klasorId: number, sinir: number): Promise<GecmisHam[]> {
  return db.sorgu<GecmisHam>(
    `SELECT o.olay, o."kisiId", ${zamanMetni('o.z')} AS zaman, o."dosyaAdi", o."surumSirasi" FROM (
       SELECT 'klasor-acildi' AS olay, olusturan_kisi_id AS "kisiId", olusturma_zamani AS z, NULL::text AS "dosyaAdi", NULL::int AS "surumSirasi"
         FROM ortak_dosyalar_klasor WHERE id = $1
       UNION ALL
       SELECT 'yetki-degisti', yetki_degistiren_kisi_id, yetki_degisme_zamani, NULL, NULL
         FROM ortak_dosyalar_klasor WHERE id = $1 AND yetki_degisme_zamani IS NOT NULL
       UNION ALL
       SELECT CASE WHEN s.sira = 1 THEN 'yuklendi' ELSE 'yeni-surum' END, s.yukleyen_kisi_id, s.zaman, d.ad, s.sira
         FROM ortak_dosyalar_surum s JOIN ortak_dosyalar_dosya d ON d.id = s.dosya_id WHERE d.klasor_id = $1
       UNION ALL
       SELECT 'arsivlendi', arsiv_kisi_id, arsiv_zamani, ad, NULL FROM ortak_dosyalar_dosya WHERE klasor_id = $1 AND arsiv_zamani IS NOT NULL
       UNION ALL
       SELECT 'geri-alindi', geri_alan_kisi_id, geri_alma_zamani, ad, NULL FROM ortak_dosyalar_dosya WHERE klasor_id = $1 AND geri_alma_zamani IS NOT NULL
       UNION ALL
       SELECT 'bilgi-degisti', bilgi_degistiren_kisi_id, bilgi_degisme_zamani, ad, NULL FROM ortak_dosyalar_dosya WHERE klasor_id = $1 AND bilgi_degisme_zamani IS NOT NULL
       UNION ALL
       -- Kalıcı silme defteri (3443): dosya silinse de satırı kalır; dört gözde istek ve sonucu ayrı olaydır.
       SELECT 'silme-istendi', isteyen_kisi_id, istek_zamani, dosya_adi, NULL FROM ortak_dosyalar_silme WHERE klasor_id = $1 AND dort_goz
       UNION ALL
       SELECT CASE durum WHEN 'silindi' THEN 'silindi' WHEN 'reddedildi' THEN 'silme-reddedildi' WHEN 'geri-cekildi' THEN 'silme-geri-cekildi'
                ELSE 'silme-dustu' END, sonuclayan_kisi_id, sonuc_zamani, dosya_adi, NULL
         FROM ortak_dosyalar_silme WHERE klasor_id = $1 AND durum <> 'acik'
     ) o ORDER BY o.z DESC LIMIT $2`,
    [klasorId, sinir],
  );
}

// Sürüm, bağın kaydı (sürüm kimliği) için önce açılır; boyut bağ kurulunca, aynı komutta yazılır.
export function surumBoyutuYaz(db: Db, surumId: number, boyut: number): Promise<unknown> {
  return db.sorgu('UPDATE ortak_dosyalar_surum SET boyut = $2 WHERE id = $1', [surumId, boyut]);
}

// Kayda bağlı klasörler (kart 3288).

export function kaynakKlasoru(db: Db, tur: string, id: number | null): Promise<{ id: number; ad: string; arsiv: boolean } | null> {
  return db.tek(
    'SELECT id, ad, arsiv FROM ortak_dosyalar_klasor WHERE kaynak_tur = $1 AND COALESCE(kaynak_id, 0) = COALESCE($2::int, 0) AND kaynak_anahtar IS NULL',
    [tur, id],
  );
}

// 4517: kimliği uuid olan kaydın (satın alma talebi) klasörü.
export function anahtarliKaynakKlasoru(db: Db, tur: string, anahtar: string): Promise<{ id: number; ad: string; arsiv: boolean } | null> {
  return db.tek('SELECT id, ad, arsiv FROM ortak_dosyalar_klasor WHERE kaynak_tur = $1 AND kaynak_anahtar = $2::uuid', [tur, anahtar]);
}

// Üst düzeyde aynı adlı kişi klasörü (kök açılırken; Risk K1).
export function kokAdiDolu(db: Db, adAnahtari: string): Promise<{ id: number } | null> {
  return db.tek('SELECT id FROM ortak_dosyalar_klasor WHERE ust_id IS NULL AND ad_anahtari = $1', [adAnahtari]);
}

// Sistem kökünün kendisi sayılmaz: eşzamanlı açılışta ilk okumadan sonra işlenen kök "ad dolu" diye reddedilmesin (4517 SA-2b).
export function baskaKokAdiDolu(db: Db, adAnahtari: string, kaynakTur: string): Promise<{ id: number } | null> {
  return db.tek(
    'SELECT id FROM ortak_dosyalar_klasor WHERE ust_id IS NULL AND ad_anahtari = $1 AND kaynak_tur IS DISTINCT FROM $2', [adAnahtari, kaynakTur],
  );
}

export function sistemAdiYaz(db: Db, id: number, ad: string, adAnahtari: string): Promise<unknown> {
  return db.sorgu(
    'UPDATE ortak_dosyalar_klasor SET ad = $2, ad_anahtari = $3, surum = surum + 1 WHERE id = $1 AND (ad <> $2 OR ad_anahtari <> $3)',
    [id, ad, adAnahtari],
  );
}

// Arşivden çıkarmada son arşivin kişisi ve zamanı iz olarak kalır.
export function klasorArsivYaz(db: Db, idler: readonly number[], arsiv: boolean, kisiId: number): Promise<{ id: number }[]> {
  if (!arsiv) {
    return db.sorgu('UPDATE ortak_dosyalar_klasor SET arsiv = false, surum = surum + 1 WHERE id = ANY($1::int[]) AND arsiv RETURNING id', [[...idler]]);
  }
  return db.sorgu(
    `UPDATE ortak_dosyalar_klasor SET arsiv = true, arsiv_kisi_id = $2, arsiv_zamani = now(), surum = surum + 1
      WHERE id = ANY($1::int[]) AND NOT arsiv RETURNING id`,
    [[...idler], kisiId],
  );
}

export function sablonOku(db: Db): Promise<{ hedef: 'siparis' | 'proje'; ad: string }[]> {
  return db.sorgu('SELECT hedef, ad FROM ortak_dosyalar_sablon ORDER BY hedef, sira');
}

export async function sablonYaz(db: Db, hedef: 'siparis' | 'proje', adlar: readonly { ad: string; adAnahtari: string }[]): Promise<void> {
  await db.sorgu('DELETE FROM ortak_dosyalar_sablon WHERE hedef = $1', [hedef]);
  if (adlar.length === 0) return;
  await db.sorgu(
    `INSERT INTO ortak_dosyalar_sablon (hedef, sira, ad, ad_anahtari)
     SELECT $1, t.sira, t.ad, t.anahtar FROM unnest($2::text[], $3::text[]) WITH ORDINALITY AS t(ad, anahtar, sira)`,
    [hedef, adlar.map((a) => a.ad), adlar.map((a) => a.adAnahtari)],
  );
}

// Açılamayan satırın kimliği: kayıt kimliği (int) ya da satın alma talebinde uuid (4517); ikisi ayrı sütundadır.
export type AcilamayanKimligi = number | string;
const kimlikSutunlari = (id: AcilamayanKimligi): [number | null, string | null] => (typeof id === 'number' ? [id, null] : [null, id]);
const KIMLIK_ESIT = 'kaynak_tur = $1 AND kaynak_id IS NOT DISTINCT FROM $2::int AND kaynak_anahtar IS NOT DISTINCT FROM $3::uuid';

export function acilamayanYaz(
  db: Db, a: { tur: string; id: AcilamayanKimligi; neden: string; zincir: unknown; kisiId: number },
): Promise<unknown> {
  return db.sorgu(
    `INSERT INTO ortak_dosyalar_acilamayan (kaynak_tur, kaynak_id, kaynak_anahtar, neden, zincir, kisi_id) VALUES ($1, $2, $3, $4, $5::jsonb, $6)
     ON CONFLICT (kaynak_tur, COALESCE(kaynak_id, 0), COALESCE(kaynak_anahtar, '00000000-0000-0000-0000-000000000000'::uuid))
     DO UPDATE SET neden = EXCLUDED.neden, zincir = EXCLUDED.zincir, kisi_id = EXCLUDED.kisi_id, zaman = now()`,
    [a.tur, ...kimlikSutunlari(a.id), a.neden.slice(0, 500), JSON.stringify(a.zincir), a.kisiId],
  );
}

export function acilamayanSil(db: Db, tur: string, id: AcilamayanKimligi): Promise<unknown> {
  return db.sorgu(`DELETE FROM ortak_dosyalar_acilamayan WHERE ${KIMLIK_ESIT}`, [tur, ...kimlikSutunlari(id)]);
}

export function acilamayanOku(db: Db, tur: string, id: AcilamayanKimligi): Promise<{ zincir: unknown; kisiId: number } | null> {
  return db.tek(`SELECT zincir, kisi_id AS "kisiId" FROM ortak_dosyalar_acilamayan WHERE ${KIMLIK_ESIT} FOR UPDATE`, [tur, ...kimlikSutunlari(id)]);
}

export function acilamayanlar(db: Db): Promise<{ tur: 'firma' | 'siparis' | 'proje' | 'rfq' | 'satin-alma-talebi' | 'kalite-gkk'; id: AcilamayanKimligi; neden: string; zincir: unknown; zaman: string }[]> {
  return db.sorgu(
    `SELECT kaynak_tur AS tur, COALESCE(to_jsonb(kaynak_id), to_jsonb(kaynak_anahtar)) AS id, neden, zincir, ${zamanMetni('zaman')} AS zaman
     FROM ortak_dosyalar_acilamayan ORDER BY zaman DESC LIMIT 200`,
  );
}

// Kök açıldıktan sonra denenip açılamayan kayıtlar. Kök yokken düşen satır burada yoktur: onun klasörü hiç denenmemiştir. Listeleme
// sınırı taşımaz: eksik kimlik toplu komutu aynı kaydı durmadan yeniden denemeye sokar.
export function denenipAcilamayanlar(db: Db): Promise<{ tur: string; id: number }[]> {
  return db.sorgu(
    `SELECT a.kaynak_tur AS tur, a.kaynak_id AS id
       FROM ortak_dosyalar_acilamayan a JOIN ortak_dosyalar_klasor kok ON kok.kaynak_tur = 'kok' AND a.zaman > kok.olusturma_zamani
      WHERE a.kaynak_tur IN ('firma', 'siparis', 'proje')`,
  );
}

// Klasörü olan kayıtların kimlikleri (toplu komutun klasörsüz sayımı için).
export function kaynakliKimlikler(db: Db): Promise<{ tur: string; id: number }[]> {
  return db.sorgu(`SELECT kaynak_tur AS tur, kaynak_id AS id FROM ortak_dosyalar_klasor WHERE kaynak_tur IN ('firma', 'siparis', 'proje')`);
}

export function topluIsler(db: Db): Promise<{ id: string; klasorSayisi: number; arsivde: number; zaman: string }[]> {
  return db.sorgu(
    `SELECT toplu_is AS id, count(*)::int AS "klasorSayisi", count(*) FILTER (WHERE arsiv)::int AS arsivde, ${zamanMetni('min(olusturma_zamani)')} AS zaman
       FROM ortak_dosyalar_klasor WHERE toplu_is IS NOT NULL GROUP BY toplu_is ORDER BY min(olusturma_zamani) DESC LIMIT 50`,
  );
}

// Toplu işin klasörleri; alt ağacında (şablon klasörleri dahil) dosya bulunanlar `dolu` işaretlidir: geri almada atlanır.
export function topluIsKlasorleri(db: Db, topluIs: string): Promise<{ id: number; dolu: boolean }[]> {
  return db.sorgu(
    `WITH RECURSIVE agac AS (
       SELECT id AS kok, id FROM ortak_dosyalar_klasor WHERE toplu_is = $1
       UNION ALL
       SELECT a.kok, k.id FROM ortak_dosyalar_klasor k JOIN agac a ON k.ust_id = a.id
     )
     SELECT a.kok AS id, bool_or(EXISTS (SELECT 1 FROM ortak_dosyalar_dosya d WHERE d.klasor_id = a.id)) AS dolu
       FROM agac a GROUP BY a.kok ORDER BY a.kok`,
    [topluIs],
  );
}

// Kalıcı silme (kart 3443).

// Silinecek ya da istenecek dosya satırı kilitlenir: aynı anda iki komut aynı dosyayı sonuçlamaz (Risk K3, S3).
export function dosyaKilitle(db: Db, klasorId: number, dosyaId: number): Promise<{ id: number; ad: string; arsiv: boolean; surum: number } | null> {
  return db.tek('SELECT id, ad, arsiv, surum FROM ortak_dosyalar_dosya WHERE id = $1 AND klasor_id = $2 FOR UPDATE', [dosyaId, klasorId]);
}

export interface SilmeIstegi { id: number; dosyaId: number; isteyenId: number; zaman: string; dosyaSurumu: number }

export function acikIstekKilitle(db: Db, dosyaId: number): Promise<SilmeIstegi | null> {
  return db.tek(
    `SELECT id, dosya_id AS "dosyaId", isteyen_kisi_id AS "isteyenId", ${zamanMetni('istek_zamani')} AS zaman, dosya_surumu AS "dosyaSurumu"
       FROM ortak_dosyalar_silme WHERE dosya_id = $1 AND durum = 'acik' FOR UPDATE`,
    [dosyaId],
  );
}

export function acikIstekler(db: Db, dosyaIdleri: readonly number[]): Promise<SilmeIstegi[]> {
  if (dosyaIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT id, dosya_id AS "dosyaId", isteyen_kisi_id AS "isteyenId", ${zamanMetni('istek_zamani')} AS zaman, dosya_surumu AS "dosyaSurumu"
       FROM ortak_dosyalar_silme WHERE dosya_id = ANY($1::int[]) AND durum = 'acik'`,
    [[...dosyaIdleri]],
  );
}

export async function silmeIstegiAc(
  db: Db, i: { klasorId: number; dosyaId: number; dosyaAdi: string; dosyaSurumu: number; kisiId: number },
): Promise<void> {
  await db.sorgu(
    `INSERT INTO ortak_dosyalar_silme (klasor_id, dosya_id, dosya_adi, dosya_surumu, dort_goz, isteyen_kisi_id, durum)
     VALUES ($1, $2, $3, $4, true, $5, 'acik')`,
    [i.klasorId, i.dosyaId, i.dosyaAdi, i.dosyaSurumu, i.kisiId],
  );
}

// Dört göz kapalıyken doğrudan silmenin satırı: isteyen ve silen aynı kişidir.
export async function dogrudanSilmeYaz(
  db: Db, i: { klasorId: number; dosyaId: number; dosyaAdi: string; dosyaSurumu: number; surumSayisi: number; kisiId: number },
): Promise<void> {
  await db.sorgu(
    `INSERT INTO ortak_dosyalar_silme (klasor_id, dosya_id, dosya_adi, dosya_surumu, surum_sayisi, dort_goz, isteyen_kisi_id, durum, sonuclayan_kisi_id, sonuc_zamani)
     VALUES ($1, $2, $3, $4, $5, false, $6, 'silindi', $6, now())`,
    [i.klasorId, i.dosyaId, i.dosyaAdi, i.dosyaSurumu, i.surumSayisi, i.kisiId],
  );
}

export async function istekSonucla(
  db: Db, id: number, durum: 'silindi' | 'reddedildi' | 'geri-cekildi' | 'dustu', kisiId: number, surumSayisi: number | null,
): Promise<void> {
  await db.sorgu(
    `UPDATE ortak_dosyalar_silme SET durum = $2, sonuclayan_kisi_id = $3, sonuc_zamani = now(), surum_sayisi = $4 WHERE id = $1 AND durum = 'acik'`,
    [id, durum, kisiId, surumSayisi],
  );
}

// Sürümler önce silinir (dosyaya yabancı anahtarları var); bağlar dosya modülünün tutamağıyla önceden kaldırılır.
export async function dosyaVeSurumleriniSil(db: Db, dosyaId: number): Promise<void> {
  await db.sorgu('DELETE FROM ortak_dosyalar_surum WHERE dosya_id = $1', [dosyaId]);
  await db.sorgu('DELETE FROM ortak_dosyalar_dosya WHERE id = $1', [dosyaId]);
}

// 3468-1: özeti verilen içeriğin etkin dosyalardaki sürümleri (aynı dosya uyarısı). Arşivdeki dosya sayılmaz; görünürlük
// süzgeci servistedir (klasör yetkisi). `son`: sürüm dosyanın son sürümü mü.
export function ozetliSurumler(db: Db, ozet: string): Promise<{ dosyaId: number; klasorId: number; ad: string; sira: number; son: boolean }[]> {
  return db.sorgu(
    `SELECT d.id AS "dosyaId", d.klasor_id AS "klasorId", d.ad, s.sira,
            s.sira = (SELECT max(s2.sira) FROM ortak_dosyalar_surum s2 WHERE s2.dosya_id = d.id) AS son
       FROM ortak_dosyalar_surum s JOIN ortak_dosyalar_dosya d ON d.id = s.dosya_id
      WHERE s.ozet = $1 AND NOT d.arsiv
      ORDER BY d.id, s.sira LIMIT 50`,
    [ozet],
  );
}

// Başka modülün seçicisi (3571): dosya kimliğiyle, klasörü bilinmeden; son sürümüyle.
export function dosyaIdle(db: Db, dosyaId: number): Promise<DosyaSatiri | null> {
  return db.tek<DosyaSatiri>(`${DOSYA_SECIMI} WHERE d.id = $1`, [dosyaId]);
}

// 4179 a: belge türleri, ayrıntı alanları ve dosyanın alan değerleri.
export interface BilgiAlaniSatiri { id: number; ad: string; tur: 'metin' | 'kayit' | 'liste'; kayitTuru: string | null; secenekler: string[]; etkin: boolean; surum: number }
export interface BelgeTuruSatiri { id: number; ad: string; etkin: boolean; surum: number; alanlar: { alanId: number; zorunlu: boolean }[] }

export function bilgiAlanlari(db: Db): Promise<BilgiAlaniSatiri[]> {
  return db.sorgu<BilgiAlaniSatiri>(
    `SELECT id, ad, tur, kayit_turu AS "kayitTuru", secenekler, etkin, surum FROM ortak_dosyalar_bilgi_alani ORDER BY sira, ad_anahtari, id`,
  );
}

export function belgeTurleri(db: Db): Promise<BelgeTuruSatiri[]> {
  return db.sorgu<BelgeTuruSatiri>(
    `SELECT t.id, t.ad, t.etkin, t.surum,
            COALESCE((SELECT json_agg(json_build_object('alanId', a.alan_id, 'zorunlu', a.zorunlu) ORDER BY a.sira)
                        FROM ortak_dosyalar_belge_turu_alani a WHERE a.tur_id = t.id), '[]'::json) AS alanlar
       FROM ortak_dosyalar_belge_turu t ORDER BY t.sira, t.ad_anahtari, t.id`,
  );
}

export async function belgeTuruEkle(db: Db, ad: string, adAnahtari: string, etkin: boolean): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO ortak_dosyalar_belge_turu (ad, ad_anahtari, etkin, sira)
     VALUES ($1, $2, $3, (SELECT COALESCE(max(sira), 0) + 10 FROM ortak_dosyalar_belge_turu)) RETURNING id`,
    [ad, adAnahtari, etkin],
  );
  if (satir === null) throw new Error('Belge türü eklenemedi.');
  return satir.id;
}

export function belgeTuruYaz(db: Db, id: number, surum: number, ad: string, adAnahtari: string, etkin: boolean): Promise<{ id: number } | null> {
  return db.tek('UPDATE ortak_dosyalar_belge_turu SET ad = $3, ad_anahtari = $4, etkin = $5, surum = surum + 1 WHERE id = $1 AND surum = $2 RETURNING id',
    [id, surum, ad, adAnahtari, etkin]);
}

export async function belgeTuruVarMi(db: Db, id: number): Promise<boolean> {
  return (await db.tek('SELECT 1 FROM ortak_dosyalar_belge_turu WHERE id = $1', [id])) !== null;
}

export async function turAlanlariniYaz(db: Db, turId: number, alanlar: readonly { alanId: number; zorunlu: boolean }[]): Promise<void> {
  await db.sorgu('DELETE FROM ortak_dosyalar_belge_turu_alani WHERE tur_id = $1', [turId]);
  if (alanlar.length === 0) return;
  await db.sorgu(
    `INSERT INTO ortak_dosyalar_belge_turu_alani (tur_id, alan_id, sira, zorunlu)
     SELECT $1, x.alan, x.sira, x.zorunlu FROM unnest($2::int[], $3::bool[]) WITH ORDINALITY AS x (alan, zorunlu, sira)`,
    [turId, alanlar.map((a) => a.alanId), alanlar.map((a) => a.zorunlu)],
  );
}

export async function bilgiAlaniEkle(
  db: Db, a: { ad: string; adAnahtari: string; tur: string; kayitTuru: string | null; secenekler: readonly string[]; etkin: boolean },
): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO ortak_dosyalar_bilgi_alani (ad, ad_anahtari, tur, kayit_turu, secenekler, etkin, sira)
     VALUES ($1, $2, $3, $4, $5::text[], $6, (SELECT COALESCE(max(sira), 0) + 10 FROM ortak_dosyalar_bilgi_alani)) RETURNING id`,
    [a.ad, a.adAnahtari, a.tur, a.kayitTuru, [...a.secenekler], a.etkin],
  );
  if (satir === null) throw new Error('Alan eklenemedi.');
  return satir.id;
}

export function bilgiAlaniYaz(
  db: Db, id: number, surum: number, a: { ad: string; adAnahtari: string; tur: string; kayitTuru: string | null; secenekler: readonly string[]; etkin: boolean },
): Promise<{ id: number } | null> {
  return db.tek(
    `UPDATE ortak_dosyalar_bilgi_alani SET ad = $3, ad_anahtari = $4, tur = $5, kayit_turu = $6, secenekler = $7::text[], etkin = $8, surum = surum + 1
      WHERE id = $1 AND surum = $2 RETURNING id`,
    [id, surum, a.ad, a.adAnahtari, a.tur, a.kayitTuru, [...a.secenekler], a.etkin],
  );
}

export async function bilgiAlaniVarMi(db: Db, id: number): Promise<boolean> {
  return (await db.tek('SELECT 1 FROM ortak_dosyalar_bilgi_alani WHERE id = $1', [id])) !== null;
}

// Alanın dosyada değeri var mı: kullanılan alanın türü değişmez (eski değerler yeni türe uymaz).
export async function alanKullaniliyorMu(db: Db, id: number): Promise<boolean> {
  return (await db.tek('SELECT 1 FROM ortak_dosyalar_dosya_bilgisi WHERE alan_id = $1 LIMIT 1', [id])) !== null;
}

export interface BilgiSatiri {
  dosyaId: number; alanId: number; metin: string | null; kayitTuru: string | null; kayitAnahtari: string | null; kayitBasligi: string | null; kayitAciklamasi: string | null; kayitYolu: string | null;
}

export function dosyaBilgileri(db: Db, dosyaIdleri: readonly number[]): Promise<BilgiSatiri[]> {
  return db.sorgu<BilgiSatiri>(
    `SELECT b.dosya_id AS "dosyaId", b.alan_id AS "alanId", b.metin, b.kayit_turu AS "kayitTuru", b.kayit_anahtari AS "kayitAnahtari", b.kayit_basligi AS "kayitBasligi",
            b.kayit_aciklamasi AS "kayitAciklamasi", b.kayit_yolu AS "kayitYolu"
       FROM ortak_dosyalar_dosya_bilgisi b JOIN ortak_dosyalar_bilgi_alani a ON a.id = b.alan_id
      WHERE b.dosya_id = ANY($1::int[]) ORDER BY b.dosya_id, a.sira, a.id`,
    [[...dosyaIdleri]],
  );
}

export interface BilgiYazimi {
  alanId: number; metin: string | null; kayitTuru: string | null; kayitAnahtari: string | null; kayitBasligi: string | null;
  kayitAciklamasi: string | null; kayitYolu: string | null;
}

// Dosyanın türü ve değerleri bütünüyle yeniden yazılır; dosyanın sürümü artar (iki kişi aynı anda düzenlerse ikincisi çakışır).
export async function dosyaBilgisiYaz(db: Db, dosyaId: number, belgeTuruId: number | null, degerler: readonly BilgiYazimi[]): Promise<void> {
  await db.sorgu('UPDATE ortak_dosyalar_dosya SET belge_turu_id = $2 WHERE id = $1', [dosyaId, belgeTuruId]);
  await db.sorgu('DELETE FROM ortak_dosyalar_dosya_bilgisi WHERE dosya_id = $1', [dosyaId]);
  for (const d of degerler) {
    await db.sorgu(
      `INSERT INTO ortak_dosyalar_dosya_bilgisi (dosya_id, alan_id, metin, kayit_turu, kayit_anahtari, kayit_basligi, kayit_aciklamasi, kayit_yolu)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [dosyaId, d.alanId, d.metin, d.kayitTuru, d.kayitAnahtari, d.kayitBasligi, d.kayitAciklamasi, d.kayitYolu],
    );
  }
}

// Bilgi düzenlemesi dosyanın sürümünü koşullu artırır (surumluGuncelle kalıbı) ve son değişikliğin izini yazar (klasör geçmişi, 4189).
export function dosyaSurumuKosullu(db: Db, dosyaId: number, surum: number, kisiId: number): Promise<{ id: number } | null> {
  return db.tek(
    `UPDATE ortak_dosyalar_dosya SET surum = surum + 1, bilgi_degistiren_kisi_id = $3, bilgi_degisme_zamani = now()
      WHERE id = $1 AND surum = $2 AND NOT arsiv RETURNING id`,
    [dosyaId, surum, kisiId],
  );
}

// 4612 a (Risk D2 not 1): projeye dosya yüklenmişse silinen teklifin projesi arşive gitmez.
export async function projeyeBagliDosyaVarMi(db: Db, projeId: number): Promise<boolean> {
  const r = await db.tek<{ var: boolean }>('SELECT EXISTS (SELECT 1 FROM ortak_dosyalar_dosya WHERE proje_id = $1) AS "var"', [projeId]);
  return r?.var ?? false;
}
