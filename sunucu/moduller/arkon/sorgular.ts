import type { Db } from '#cekirdek/db.ts';
import { eklenenKimlikKilidiSql, eklenenKimlikKilitliSql, islemKilidiAl, islemKilidiDene } from '#cekirdek/kilit.ts';
import type { Dilim } from '#cekirdek/liste.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { AnomaliOlayTuru, ArkonDeposu, ArkonKayitTuru } from '#paylasilan/sozlesme/arkon.ts';
import type { UretimAkisiPenceresi } from '#paylasilan/sozlesme/uretim-akisi.ts';
import type { GunlukHedefKaydi } from './gunluk-hedef-kurallar.ts';
import type { HazirVeriIslemi, IletiAraligi, KayitSutunlari, KonumKimlikleri } from './kurallar.ts';

export interface BelgeSatiri {
  kimlik: string;
  surum: number;
  govde: unknown;
}

const BELGE = 'kimlik, surum::float8 AS surum, govde';

export function belgeler(db: Db, depo: ArkonDeposu): Promise<BelgeSatiri[]> {
  return db.sorgu<BelgeSatiri>(`SELECT ${BELGE} FROM arkon_belge WHERE depo = $1 ORDER BY kimlik`, [depo]);
}

// 2319 (2311 S10): Bakım deposunun periyodik bakım planları (maint `type: 'plan'`); plan girdisi okur (disari.ts periyodikBakimlar).
export function periyodikBakimBelgeleri(db: Db): Promise<BelgeSatiri[]> {
  return db.sorgu<BelgeSatiri>(`SELECT ${BELGE} FROM arkon_belge WHERE depo = 'maint' AND govde->>'type' = 'plan' ORDER BY kimlik`);
}

// 5338: kapanmamış arıza kayıtları, rolden bağımsız; çağıran yalnız yerini ve açılışını kullanır, içeriğini vermez.
export function acikArizaBelgeleri(db: Db): Promise<BelgeSatiri[]> {
  return db.sorgu<BelgeSatiri>(`SELECT ${BELGE} FROM arkon_belge WHERE depo = 'maint' AND govde->>'type' = 'ariza' AND govde->>'status' IS DISTINCT FROM 'done' ORDER BY kimlik`);
}

// Emrin paketleri: emir paketi (`tmi-ue-<id>`) ve iş emri ya da parça paketleri (gövdedeki `tmi.emirId`).
export function emirPaketleri(db: Db, emirIdler: readonly number[]): Promise<{ emir_id: number; govde: unknown; degisti: string }[]> {
  return db.sorgu(
    `SELECT COALESCE(CASE WHEN kimlik ~ '^tmi-ue-[0-9]+$' THEN substring(kimlik from 8)::int END, (govde->'tmi'->>'emirId')::int) AS emir_id,
            govde, ${zamanMetni('degisti')} AS degisti
       FROM arkon_belge
      WHERE depo = 'pkgs' AND (kimlik = ANY($1::text[]) OR (jsonb_typeof(govde->'tmi'->'emirId') = 'number' AND govde->'tmi'->>'emirId' = ANY($2::text[])))`,
    [emirIdler.map((id) => `tmi-ue-${id}`), emirIdler.map(String)],
  );
}

export interface IsEmriPaketDurumu { is_emri_id: number; parca: boolean; durum: string | null; parcaNo: number | null; surum: unknown; yayinAni: unknown }
// İş emri paketlerinin Hazırlık durumu (2227): bütün paket (`tmi-ie-<id>`) ve elle bölünmüş işin parça paketleri (`tmi-ie-<id>-p<no>`),
// kayıtlı paketin `status` alanıyla; kaydı olmayan paket listede yoktur.
export function isEmriPaketDurumlari(db: Db, isEmriIdler: readonly number[]): Promise<IsEmriPaketDurumu[]> {
  return db.sorgu(
    `SELECT substring(kimlik from '^tmi-ie-([0-9]+)')::int AS is_emri_id, kimlik ~ '-p[0-9]+$' AS parca, govde->>'status' AS durum,
            substring(kimlik from '-p([0-9]+)$')::int AS "parcaNo", govde->'version' AS surum, govde->'publishedAt' AS "yayinAni"
       FROM arkon_belge
      WHERE depo = 'pkgs' AND kimlik ~ '^tmi-ie-[0-9]+(-p[0-9]+)?$' AND substring(kimlik from '^tmi-ie-([0-9]+)') = ANY($1::text[])`,
    [isEmriIdler.map(String)],
  );
}

// 5682: gönderilmiş paketlerin taşıdığı parça numune planının sürümü; plan alınmamış pakette ve emre özel planla giden pakette null.
export function yayindakiNumuneSurumleri(db: Db, isEmriIdler: readonly number[]): Promise<{ isEmriId: number; surum: number | null; emir: boolean }[]> {
  return db.sorgu(
    `SELECT substring(kimlik from '^tmi-ie-([0-9]+)')::int AS "isEmriId", CASE WHEN jsonb_typeof(govde#>'{kmNumune,surum}') = 'number' THEN (govde#>>'{kmNumune,surum}')::int END AS surum,
            coalesce(govde#>'{kmNumune,emir}' = 'true'::jsonb, false) AS emir
       FROM arkon_belge
      WHERE depo = 'pkgs' AND govde->>'status' = 'published' AND kimlik ~ '^tmi-ie-[0-9]+(-p[0-9]+)?$' AND substring(kimlik from '^tmi-ie-([0-9]+)') = ANY($1::text[])`,
    [isEmriIdler.map(String)],
  );
}

// Bölünmemiş işin kayıtlı paketi: durumu ve kontrol planı. Kaydı olmayan iş emri gelmez.
// cizimsiz: malzemenin çizimi önerildiği hâlde pakete konmamış. uyari, eksikle: son yayın satırındaki eksik maddeler. sonGonderim: geçmişin son satırı.
export function isEmriPaketPlanlari(db: Db, isEmriIdler: readonly number[]): Promise<IsEmriPaketPlani[]> {
  return db.sorgu(
    `SELECT substring(kimlik from '^tmi-ie-([0-9]+)')::int AS "isEmriId", kimlik ~ '-p[0-9]+$' AS parca, substring(kimlik from '-p([0-9]+)$')::int AS "parcaNo", govde->>'status' AS durum,
            CASE WHEN kimlik ~ '-p[0-9]+$' THEN NULL ELSE govde->'plan' END AS plan, coalesce(govde->'dirty' = 'true'::jsonb, false) AS degisti,
            coalesce(govde->>'from' = 'tmi' AND coalesce(govde->'files', '[]'::jsonb) = '[]'::jsonb AND jsonb_path_exists(govde, '$.malzemeCizimleri[*]'), false) AS cizimsiz,
            coalesce(jsonb_path_exists(govde, '$.history[last].uyari.m[*]'), false) AS uyari, coalesce(jsonb_path_exists(govde, '$.history[last].eksikle.m[*]'), false) AS eksikle,
            govde->'version' AS surum, govde->'publishedAt' AS "yayinAni", govde->'history'->-1 AS "sonGonderim",
            EXISTS (SELECT 1 FROM arkon_belge s WHERE s.depo = 'results' AND s.kimlik = b.kimlik AND s.govde->>'state' = 'done') AS bitti
       FROM arkon_belge b
      WHERE depo = 'pkgs' AND kimlik ~ '^tmi-ie-[0-9]+(-p[0-9]+)?$' AND substring(kimlik from '^tmi-ie-([0-9]+)') = ANY($1::text[])`,
    [isEmriIdler.map(String)],
  );
}

export function belge(db: Db, depo: ArkonDeposu, kimlik: string): Promise<BelgeSatiri | null> {
  return db.tek<BelgeSatiri>(`SELECT ${BELGE} FROM arkon_belge WHERE depo = $1 AND kimlik = $2`, [depo, kimlik]);
}

export interface IsEmriPaketPlani { isEmriId: number; parca: boolean; parcaNo: number | null; durum: string | null; plan: unknown; degisti: boolean; cizimsiz: boolean; uyari: boolean; eksikle: boolean; bitti: boolean; surum: unknown; yayinAni: unknown; sonGonderim: unknown }

// İşin ve parçalarının sonuç kayıtlarındaki çözülmemiş operatör notları; notu olmayan kayıt gelmez. parcaNo null: bütün iş.
export function acikResimNotlari(db: Db, isEmriIdler: readonly number[]): Promise<{ isEmriId: number; parcaNo: number | null; adet: number }[]> {
  return db.sorgu(
    `SELECT substring(kimlik from '^tmi-ie-([0-9]+)')::int AS "isEmriId", substring(kimlik from '-p([0-9]+)$')::int AS "parcaNo", count(*)::int AS adet
       FROM arkon_belge, jsonb_path_query(govde, '$.pins[*] ? (!(@.status == "done"))')
      WHERE depo = 'results' AND kimlik ~ '^tmi-ie-[0-9]+(-p[0-9]+)?$' AND substring(kimlik from '^tmi-ie-([0-9]+)') = ANY($1::text[])
      GROUP BY 1, 2`,
    [isEmriIdler.map(String)],
  );
}

// Yazmadan önce satır kilitlenir: aynı belgeye eşzamanlı ikinci yazım ilkinin sürümünü görerek karar verir.
export async function surumKilitle(db: Db, depo: ArkonDeposu, kimlik: string): Promise<number | null> {
  const satir = await db.tek<{ surum: number }>(
    'SELECT surum::float8 AS surum FROM arkon_belge WHERE depo = $1 AND kimlik = $2 FOR UPDATE',
    [depo, kimlik],
  );
  return satir?.surum ?? null;
}

// 4479 D3: emrin paketlerinin (emir paketi, adım paketi ve parçaları) sonuç belgeleri kilitli okunur.
export function paketSonuclariKilitle(db: Db, paketler: readonly string[]): Promise<{ kimlik: string; surum: number; govde: unknown }[]> {
  return db.sorgu(
    `SELECT kimlik, surum::float8 AS surum, govde FROM arkon_belge
      WHERE depo = 'results' AND (kimlik = ANY($1::text[]) OR substring(kimlik from '^(tmi-ie-[0-9]+)-p[0-9]+$') = ANY($1::text[]))
      ORDER BY kimlik FOR UPDATE`,
    [[...new Set(paketler)]],
  );
}

// İlk yazımda iki istek aynı anda satır ekleyebilir: ikincisi birincil anahtara takılır, çakışma olarak döner.
export async function belgeYaz(
  db: Db, depo: ArkonDeposu, kimlik: string, govde: unknown, surum: number, kisiId: number,
): Promise<boolean> {
  const sonuc = await db.sorgu(
    `INSERT INTO arkon_belge (depo, kimlik, govde, surum, degistiren_id) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (depo, kimlik) DO UPDATE SET govde = EXCLUDED.govde, surum = EXCLUDED.surum,
       degistiren_id = EXCLUDED.degistiren_id, degisti = now()
     RETURNING kimlik`,
    [depo, kimlik, JSON.stringify(govde), surum, kisiId],
  );
  return sonuc.length > 0;
}

// 4232-4: paketin hazır verisi (kurallar.ts hazirVeriyiBol). Satırlar paket satırından sonra yazılır (yabancı anahtar).
export async function hazirVeriYaz(db: Db, kimlik: string, islem: HazirVeriIslemi): Promise<void> {
  if (islem.tur === 'koru') return;
  await db.sorgu(`DELETE FROM arkon_hazir_veri WHERE depo = 'pkgs' AND kimlik = $1`, [kimlik]);
  if (islem.tur === 'kopyala') {
    await db.sorgu(
      `INSERT INTO arkon_hazir_veri (kimlik, anahtar, govde) SELECT $1, anahtar, govde FROM arkon_hazir_veri WHERE depo = 'pkgs' AND kimlik = $2`,
      [kimlik, islem.kaynak],
    );
  }
  if (islem.tur === 'yaz') {
    await db.sorgu(
      'INSERT INTO arkon_hazir_veri (kimlik, anahtar, govde) SELECT $1, s.anahtar, s.govde FROM jsonb_each($2::jsonb) AS s(anahtar, govde)',
      [kimlik, JSON.stringify(islem.derived)],
    );
  }
}

export async function hazirVeriAnahtarla(db: Db, anahtarlar: readonly string[]): Promise<Map<string, unknown>> {
  if (anahtarlar.length === 0) return new Map();
  const satirlar = await db.sorgu<{ anahtar: string; govde: unknown }>(
    // Yalnız yayındaki paketin kaydı (taslağın yarım işi başka pakete yayılmaz); birden çok yayında en yeni yazılan.
    `SELECT DISTINCT ON (h.anahtar) h.anahtar, h.govde FROM arkon_hazir_veri h
       JOIN arkon_belge b ON b.depo = h.depo AND b.kimlik = h.kimlik
      WHERE h.depo = 'pkgs' AND h.anahtar = ANY($1::text[]) AND b.govde->>'status' <> 'draft'
      ORDER BY h.anahtar, b.degisti DESC, h.kimlik`,
    [[...new Set(anahtarlar)]],
  );
  return new Map(satirlar.map((s) => [s.anahtar, s.govde]));
}

export async function hazirVerileri(db: Db, kimlikler: readonly string[]): Promise<Map<string, Record<string, unknown>>> {
  if (kimlikler.length === 0) return new Map();
  const satirlar = await db.sorgu<{ kimlik: string; derived: Record<string, unknown> }>(
    `SELECT kimlik, jsonb_object_agg(anahtar, govde) AS derived FROM arkon_hazir_veri WHERE depo = 'pkgs' AND kimlik = ANY($1::text[]) GROUP BY kimlik`,
    [[...new Set(kimlikler)]],
  );
  return new Map(satirlar.map((s) => [s.kimlik, s.derived]));
}

// Geri dönüş (4232-4, göç 3 geri alınırken): hazır veri satırları paket gövdesine geri yazılır; ardından sunucu kodu geri alınır.
export const HAZIR_VERI_GERI_DONUS_SQL = `UPDATE arkon_belge b
   SET govde = jsonb_set(b.govde, '{derived}', COALESCE(
     (SELECT jsonb_object_agg(h.anahtar, h.govde) FROM arkon_hazir_veri h WHERE h.depo = 'pkgs' AND h.kimlik = b.govde->'derived'->>'$hazir'), '{}'::jsonb))
 WHERE b.depo = 'pkgs' AND jsonb_typeof(b.govde->'derived') = 'object' AND b.govde->'derived' ? '$hazir'`;

export async function belgeSil(db: Db, depo: ArkonDeposu, kimlik: string): Promise<void> {
  await db.sorgu('DELETE FROM arkon_belge WHERE depo = $1 AND kimlik = $2', [depo, kimlik]);
}

// Son lot kararı ret olan paketler ve ret kaydının numarası (4816).
// 5572: kabul edilmiş lot da döner; kabulde redler, lotun son karardan önceki kararlarının kayıtlarıdır (rette null). Önceki kararı yoksa boştur:
// yalnız reddedilmiş işten bölünmüş kolda yeniden karara girebilir (5625), çağıran süzer.
export interface SonLotKarari { no: string; redler: string[] | null }
export async function yenidenSunulabilirLotlar(db: Db, kimlikler: readonly string[]): Promise<Map<string, SonLotKarari>> {
  if (kimlikler.length === 0) return new Map();
  const satirlar = await db.sorgu<SonLotKarari & { kimlik: string }>(
    `SELECT kimlik, govde #>> '{lotKarari,kayit,no}' AS no,
            CASE WHEN govde #>> '{lotKarari,kayit,karar}' = 'Kabul' THEN ARRAY(SELECT x #>> '{kayit,no}' FROM jsonb_array_elements(CASE WHEN jsonb_typeof(govde->'oncekiLotKararlari') = 'array' THEN govde->'oncekiLotKararlari' ELSE '[]' END) x WHERE x #>> '{kayit,no}' IS NOT NULL) END AS redler
       FROM arkon_belge
      WHERE depo = 'results' AND kimlik = ANY($1::text[]) AND govde #>> '{lotKarari,kayit,karar}' IN ('Ret', 'Kabul')`, [kimlikler]);
  return new Map(satirlar.map(({ kimlik, no, redler }) => [kimlik, { no, redler }]));
}

// Sonucu "bitti" yazılmış ama son kabul edilen olayı bitirme olmayan paketler (reddedilen bitirme kayda hiç girmez ya da reddedilmiş kalır).
// Hiç olayı olmayan paket belirsizdir, dönmez.
export async function bitisiYazilmamisPaketler(db: Db, kimlikler: readonly string[]): Promise<Set<string>> {
  if (kimlikler.length === 0) return new Set();
  const satirlar = await db.sorgu<{ kimlik: string }>(
    `SELECT b.kimlik FROM arkon_belge b
      CROSS JOIN LATERAL (
        SELECT k.govde->>'state' AS durum FROM arkon_kayit k
         WHERE k.tur = 'events' AND k.paket_id = b.kimlik
           AND NOT EXISTS (SELECT 1 FROM arkon_tmi_yansima y WHERE y.kayit_id = k.id AND y.sonuc = 'reddedildi')
         ORDER BY k.zaman DESC, k.id DESC LIMIT 1) son
      WHERE b.depo = 'results' AND b.kimlik = ANY($1::text[]) AND b.govde->>'state' = 'done' AND son.durum <> 'done'`,
    [[...new Set(kimlikler)]],
  );
  return new Set(satirlar.map((s) => s.kimlik));
}

export const kayitYazildiMi = async (db: Db, tur: ArkonKayitTuru, cid: string): Promise<boolean> =>
  (await db.tek('SELECT 1 FROM arkon_kayit_cid WHERE tur = $1 AND cid = $2', [tur, cid])) !== null;

export async function kayitEkle(
  db: Db, tur: ArkonKayitTuru, s: KayitSutunlari, govde: unknown, kisiId: number, kimlikler: KonumKimlikleri,
): Promise<number | null> {
  // Yinelenen gönderim koruma tablosunda elenir (göç 20261108063300): bölümlü kayıt tablosu (tur, cid) tekilliğini tutamaz.
  const sonuc = await db.sorgu<{ id: number }>(
    `WITH yeni AS (INSERT INTO arkon_kayit_cid (tur, cid) VALUES ($1, $2) ON CONFLICT (tur, cid) DO NOTHING RETURNING tur)
     INSERT INTO arkon_kayit (tur, cid, zaman, makine, is_merkezi, emir_no, paket_id, madde_id, govde, kisi_id, istasyon_id, is_merkezi_id, varis)
     SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, now() FROM yeni RETURNING id`,
    [tur, s.cid, s.zaman, s.makine, s.isMerkezi, s.emirNo, s.paketId, s.maddeId, JSON.stringify(govde), kisiId, kimlikler.istasyonId, kimlikler.isMerkeziId],
  );
  return sonuc[0]?.id ?? null;
}

// Kayıt başına tek yansıma (UNIQUE kayit_id); yinelenen kayıt yansıtılmaz. Yansıma satırı Arkon kaydıyla aynı işlemde yazılır.
// Kaydın zamanı bağın parçasıdır (bölümlü tablo) ve kayıttan okunur; kayıt yoksa boş zamanı NOT NULL reddeder.
export async function yansimaYaz(
  db: Db, kayitId: number, emirId: number | null, kisiId: number, sonuc: 'bekliyor' | 'yazildi' | 'reddedildi' | 'eslenemedi', neden: string | null,
): Promise<void> {
  await db.sorgu(
    `INSERT INTO arkon_tmi_yansima (kayit_id, kayit_zaman, emir_id, kisi_id, sonuc, neden)
     VALUES ($1, (SELECT zaman FROM arkon_kayit WHERE id = $1), $2, $3, $4, $5) ON CONFLICT (kayit_id) DO NOTHING`,
    [kayitId, emirId, kisiId, sonuc, neden],
  );
}

// Emir başına işleme kilidi (işlem sonuna kadar), bekletmeden yoklanır: başka işleyici tutuyorsa false.
export async function emirKilidiniDene(db: Db, emirId: number): Promise<boolean> {
  return islemKilidiDene(db, `arkon-yansima-emir-${emirId}`);
}

export async function kisaBekle(db: Db): Promise<void> {
  await db.sorgu('SELECT pg_sleep(0.05)');
}

export interface BekleyenYansima {
  id: number;
  kayit_id: number;
  cid: string;
  makine: string | null;
  is_merkezi: string | null;
  emir_no: string | null;
  tur: ArkonKayitTuru;
  govde: Record<string, unknown>;
  kisi_id: number;
  // Arkon kaydının zamanı (ISO); TMI satırları bununla yazılır.
  zaman: string;
  son_hata: string | null;
  // Yeniden deneme aralığı dolduysa (ya da hiç denenmediyse) true. Aralık denemeyle uzar: 5 sn x 2^deneme, en çok 1 saat.
  uygun: boolean;
}

// Emrin bekleyenleri Arkon kayıt sırasıyla: sıra bozulmadan işlenir.
export const BEKLEYEN_YANSIMALAR_SQL = `SELECT y.id::float8 AS id, y.kayit_id::float8 AS kayit_id, k.cid, k.makine, k.is_merkezi, k.emir_no, k.tur, k.govde, y.kisi_id, ${zamanMetni('k.zaman')} AS zaman, y.son_hata,
            (y.son_deneme IS NULL OR y.son_deneme < now() - make_interval(secs => least(3600::float8, 5 * power(2, least(y.deneme, 10))))) AS uygun
       FROM arkon_tmi_yansima y JOIN arkon_kayit k ON k.id = y.kayit_id
      WHERE y.sonuc = 'bekliyor' AND y.emir_id = $1
      ORDER BY y.kayit_id`;

export function bekleyenYansimalar(db: Db, emirId: number): Promise<BekleyenYansima[]> {
  return db.sorgu<BekleyenYansima>(BEKLEYEN_YANSIMALAR_SQL, [emirId]);
}

// Bekleyeni olan emirlerden yalnız ÖNDEKİ bekleyeni denemeye hazır (aralığı dolmuş) olanlar, en eski bekleyene göre: aralık bekleyen emirler sırayı doldurmaz.
export const BEKLEYEN_EMIRLER_SQL = `SELECT emir_id FROM (
    SELECT DISTINCT ON (emir_id) emir_id, kayit_id,
           (son_deneme IS NULL OR son_deneme < now() - make_interval(secs => least(3600::float8, 5 * power(2, least(deneme, 10))))) AS uygun
      FROM arkon_tmi_yansima WHERE sonuc = 'bekliyor' ORDER BY emir_id, kayit_id
  ) bas WHERE uygun ORDER BY kayit_id LIMIT $1`;

export async function bekleyenEmirler(db: Db, sinir: number): Promise<number[]> {
  const satirlar = await db.sorgu<{ emir_id: number }>(BEKLEYEN_EMIRLER_SQL, [sinir]);
  return satirlar.map((s) => s.emir_id);
}

export async function yansimaSonuclandir(db: Db, id: number, sonuc: 'yazildi' | 'reddedildi' | 'eslenemedi', neden: string | null): Promise<void> {
  await db.sorgu('UPDATE arkon_tmi_yansima SET sonuc = $2, neden = $3, son_deneme = now() WHERE id = $1 AND sonuc = \'bekliyor\'', [id, sonuc, neden]);
}

// Bu istekte TMI'nin reddettiği kayıtlar ve TMI'ye yazılamayan sayımlar (denetim #24): ret iletisi TMI kuralının kendi metnidir
// (operatöre olduğu gibi gösterilir). Beklenen eşlenemezleri çağıran ayıklar (`kurallar.ts gizliYansimaTuru`).
export function reddedilenYansimalar(
  db: Db, kayitIdleri: readonly number[],
): Promise<{ cid: string; neden: string; tur: string; sonuc: 'reddedildi' | 'eslenemedi'; emirId: number | null; paket: unknown }[]> {
  if (kayitIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT k.cid, y.neden, k.tur, y.sonuc, y.emir_id AS "emirId", k.govde->'pkgId' AS paket FROM arkon_tmi_yansima y JOIN arkon_kayit k ON k.id = y.kayit_id
      WHERE y.kayit_id = ANY($1::bigint[]) AND (y.sonuc = 'reddedildi' OR (y.sonuc = 'eslenemedi' AND k.tur = 'counts')) AND y.neden IS NOT NULL
      ORDER BY k.id`, [[...kayitIdleri]]);
}

// Reddedilmiş başlatmanın devralmayla yazıldığı kayıt: satır çözülmüştür (yalnız kişinin kendi kaydı ve yalnız reddedilmiş satır). Satır sayısını döner.
// 3337-2 a: devralmayı doğuran reddedilmiş başlatma kaydının gövdesi (kartı ya da kartsız gerekçesi oradadır).
export async function reddedilenBaslatmaGovdesi(db: Db, cid: string, kisiId: number, emirId: number): Promise<Readonly<Record<string, unknown>> | null> {
  return (await db.tek<{ govde: Record<string, unknown> }>(
    `SELECT k.govde FROM arkon_tmi_yansima y JOIN arkon_kayit k ON k.id = y.kayit_id
      WHERE k.tur = 'events' AND k.cid = $1 AND y.kisi_id = $2 AND y.emir_id = $3 AND y.sonuc = 'reddedildi' ORDER BY y.id DESC LIMIT 1`, [cid, kisiId, emirId]))?.govde ?? null;
}
// 4213-2: gerekçe onayı yalnız kişinin kendi, reddedilmiş ve çözülmemiş başlatma kaydı içindir. Kaydın son yansıması (kişi ve sonuç)
// ayrımı verir: yok, başkasının, zaten çözülmüş. Satır kilitlenir: aynı kayda iki onay sırayla görülür, ikincisi çözülmüş bulur.
export async function baslatmaYansimasiHali(db: Db, cid: string, emirId: number): Promise<{ kisiId: number; sonuc: string } | null> {
  return db.tek<{ kisiId: number; sonuc: string }>(
    `SELECT y.kisi_id AS "kisiId", y.sonuc FROM arkon_tmi_yansima y JOIN arkon_kayit k ON k.id = y.kayit_id
      WHERE k.tur = 'events' AND k.cid = $1 AND y.emir_id = $2 ORDER BY y.id DESC LIMIT 1 FOR UPDATE OF y`, [cid, emirId]);
}
export async function yansimaDevralindi(db: Db, cid: string, kisiId: number, emirId: number): Promise<number> {
  const satirlar = await db.sorgu<{ id: number }>(
    `UPDATE arkon_tmi_yansima y SET sonuc = 'yazildi', neden = NULL, son_deneme = now()
       FROM arkon_kayit k
      WHERE k.id = y.kayit_id AND k.tur = 'events' AND k.cid = $1 AND y.kisi_id = $2 AND y.emir_id = $3 AND y.sonuc = 'reddedildi' RETURNING y.id`, [cid, kisiId, emirId]);
  return satirlar.length;
}

// Geçici hata: satır bekliyor kalır; deneme sayısı ve son hata saklanır.
export async function yansimaGecici(db: Db, id: number, hata: string): Promise<void> {
  await db.sorgu('UPDATE arkon_tmi_yansima SET deneme = deneme + 1, son_hata = $2, son_deneme = now() WHERE id = $1', [id, hata]);
}

// Geri alınan işlemenin nedeni emrin bekleyen satırlarına yazılır; deneme sayılmaz ve sayım ertelemesi işareti korunur.
export async function bekleyenlereNedenYaz(db: Db, emirId: number, ozet: string, ertelemeIsareti: string): Promise<void> {
  await db.sorgu(
    "UPDATE arkon_tmi_yansima SET son_hata = $2 WHERE emir_id = $1 AND sonuc = 'bekliyor' AND son_hata IS DISTINCT FROM $3",
    [emirId, ozet, ertelemeIsareti],
  );
}

export interface KayitSuzgeci {
  makine: string | null;
  isMerkezi: string | null;
  baslangic: Date | null;
  bitis: Date | null;
  emirNo: string | null;
  paketId: string | null;
  madde: number | null;
  sinir: number;
  varisSonra: Date | null;
  // Kapsam dışı iş merkezlerinin kodları (boş: süzgeç yok). Satırın iş merkezi, istasyon (makine sütunu) ya da makine (mc) kodu burada ise satır dönmez.
  yasak: { merkez: readonly string[]; istasyon: readonly string[]; makine: readonly string[] };
  // Kısıtlı kişide: satır bu kodlardan en az birini taşımalı (null: kısıt yok).
  izinli: { merkez: readonly string[]; istasyon: readonly string[]; makine: readonly string[] } | null;
}

// Süzgeç verilmeyen alan koşul koymaz. Sıra eskiden yeniye; sınır en yenileri bırakır. Artımlı okuma ayrı metindir (varış süzgeci $17).
const kayitlarSql = (artimli: boolean): string => `SELECT govde, zaman FROM (
       SELECT id, govde, zaman FROM arkon_kayit
        WHERE tur = $1
          AND ($2::text IS NULL OR makine = $2) AND ($3::text IS NULL OR is_merkezi = $3)
          AND ($4::timestamptz IS NULL OR zaman >= $4) AND ($5::timestamptz IS NULL OR zaman < $5)
          AND ($6::text IS NULL OR emir_no = $6) AND ($7::text IS NULL OR paket_id = $7)
          AND ($8::int IS NULL OR madde_id = $8)
          AND NOT coalesce(is_merkezi = ANY($10::text[]), false) AND NOT coalesce(makine = ANY($11::text[]), false)
          AND NOT coalesce(govde->>'mc' = ANY($12::text[]), false)
          AND ($13::boolean IS NOT TRUE OR coalesce(is_merkezi = ANY($14::text[]), false) OR coalesce(makine = ANY($15::text[]), false)
               OR coalesce(govde->>'mc' = ANY($16::text[]), false))
          ${artimli ? 'AND varis >= $17' : ''}
        ORDER BY zaman DESC, id DESC LIMIT $9
     ) son ORDER BY zaman, id`;
export const KAYITLAR_SQL = kayitlarSql(false);
export const KAYITLAR_ARTIMLI_SQL = kayitlarSql(true);

export function kayitlar(db: Db, tur: ArkonKayitTuru, f: KayitSuzgeci): Promise<{ govde: Record<string, unknown>; zaman: Date }[]> {
  const parametreler = [tur, f.makine, f.isMerkezi, f.baslangic, f.bitis, f.emirNo, f.paketId, f.madde, f.sinir, f.yasak.merkez, f.yasak.istasyon,
    f.yasak.makine, f.izinli !== null, f.izinli?.merkez ?? [], f.izinli?.istasyon ?? [], f.izinli?.makine ?? []];
  return f.varisSonra === null ? db.sorgu(KAYITLAR_SQL, parametreler) : db.sorgu(KAYITLAR_ARTIMLI_SQL, [...parametreler, f.varisSonra]);
}

// Tek paketin konum alanları (gövdenin tamamı okunmaz): sonuç, numune ve malzeme kayıtlarının kapsamı bundan çözülür.
export function paketKonumu(db: Db, kimlik: string): Promise<{ machine: string | null; mc: string | null } | null> {
  return db.tek("SELECT govde->>'machine' AS machine, govde->>'mc' AS mc FROM arkon_belge WHERE depo = 'pkgs' AND kimlik = $1", [kimlik]);
}

export function paketKonumlari(db: Db): Promise<{ kimlik: string; machine: string | null; mc: string | null }[]> {
  return db.sorgu("SELECT kimlik, govde->>'machine' AS machine, govde->>'mc' AS mc FROM arkon_belge WHERE depo = 'pkgs'");
}

export function paketKonumlariKimlikle(db: Db, kimlikler: readonly string[]): Promise<{ kimlik: string; machine: string | null; mc: string | null }[]> {
  return db.sorgu("SELECT kimlik, govde->>'machine' AS machine, govde->>'mc' AS mc FROM arkon_belge WHERE depo = 'pkgs' AND kimlik = ANY($1)", [kimlikler]);
}

export const PAKET_KONUMLARI_NO_SQL = "SELECT govde->>'machine' AS machine, govde->>'mc' AS mc FROM arkon_belge WHERE depo = 'pkgs' AND govde->>'no' = $1";

export function paketKonumlariNoIle(db: Db, no: string): Promise<{ machine: string | null; mc: string | null }[]> {
  return db.sorgu(PAKET_KONUMLARI_NO_SQL, [no]);
}

// Arkon büyük ikili veriyi belgede her derinlikte { "$blob": özet } diye anar (arkon/web/src/data/store.ts `toWire`). 3B ağı yalnız
// paketin hazır verisinde anılır: hazır veri tablosu da aranır.
export function dosyayiAnanBelgeler(db: Db, ozet: string): Promise<{ depo: ArkonDeposu; kimlik: string }[]> {
  return db.sorgu(
    `SELECT depo, kimlik FROM arkon_belge WHERE jsonb_path_exists(govde, '$.** ? (@."$blob" == $ozet)', jsonb_build_object('ozet', $1::text))
     UNION
     SELECT depo, kimlik FROM arkon_hazir_veri WHERE jsonb_path_exists(govde, '$.** ? (@."$blob" == $ozet)', jsonb_build_object('ozet', $1::text))`,
    [ozet]);
}

// Aynı parça yeniden gelirse (bağlantı kopup tekrar gönderildi) yenisi geçerlidir; şerit (özet, kişi) servis katmanında kişi kilidiyle korunur.
export async function parcaYaz(db: Db, ozet: string, sira: number, toplam: number, icerik: Buffer, yukleyenId: number): Promise<void> {
  await db.sorgu(
    `INSERT INTO arkon_dosya_parcasi (ozet, sira, toplam, icerik, yukleyen_id) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (ozet, yukleyen_id, sira) DO UPDATE SET toplam = EXCLUDED.toplam, icerik = EXCLUDED.icerik`,
    [ozet, sira, toplam, icerik, yukleyenId],
  );
}

export async function seritParcaSayisi(db: Db, ozet: string, kisiId: number): Promise<number> {
  return (await db.tek<{ n: number }>('SELECT count(*)::int AS n FROM arkon_dosya_parcasi WHERE ozet = $1 AND yukleyen_id = $2', [ozet, kisiId]))?.n ?? 0;
}

// Kişi başına işlem kilidi: eşzamanlı ilk parçalar kişi sınırını aşmaz. Özet kilidi yalnız tamamlamada alınır (önce kişi, sonra depo, sonra özet).
export async function kisiKilitle(db: Db, kisiId: number): Promise<void> {
  await islemKilidiAl(db, `arkon-yukleme-kisi-${kisiId}`);
}

// Depo geneli kilit: farklı kişilerin eşzamanlı yüklemeleri depo toplam sınırını birlikte aşmasın. Sıra: kişi, depo, özet.
export async function depoKilitle(db: Db): Promise<void> {
  await islemKilidiAl(db, 'arkon-yukleme-depo');
}

export async function ozetKilitle(db: Db, ozet: string): Promise<void> {
  await islemKilidiAl(db, `arkon-yukleme-ozet-${ozet}`);
}

export async function kisiAcikYuklemeleri(db: Db, kisiId: number): Promise<{ adet: number; bayt: number }> {
  const satir = await db.tek<{ adet: number; bayt: number }>(
    `SELECT count(DISTINCT ozet)::int AS adet, coalesce(sum(length(icerik)), 0)::float8 AS bayt
       FROM arkon_dosya_parcasi WHERE yukleyen_id = $1`,
    [kisiId],
  );
  return satir ?? { adet: 0, bayt: 0 };
}

// Arkon şeridindeki açık yüklemelerin parçaları; tamamlanan dosyalar ortak depodadır (depo sınırı ikisinin toplamıdır).
export async function acikParcaBayti(db: Db): Promise<number> {
  const satir = await db.tek<{ bayt: number }>('SELECT coalesce(sum(length(icerik)), 0)::float8 AS bayt FROM arkon_dosya_parcasi');
  return satir?.bayt ?? 0;
}

export async function parcaBoyutu(db: Db, ozet: string, sira: number, kisiId: number): Promise<number> {
  const satir = await db.tek<{ boyut: number }>(
    'SELECT length(icerik)::float8 AS boyut FROM arkon_dosya_parcasi WHERE ozet = $1 AND sira = $2 AND yukleyen_id = $3', [ozet, sira, kisiId]);
  return satir?.boyut ?? 0;
}

// Yalnız verilen kişinin şeridini siler.
export async function yuklemeyiAt(db: Db, ozet: string, kisiId: number): Promise<void> {
  await db.sorgu('DELETE FROM arkon_dosya_parcasi WHERE ozet = $1 AND yukleyen_id = $2', [ozet, kisiId]);
}

export function parcalar(db: Db, ozet: string, kisiId: number): Promise<{ sira: number; toplam: number; icerik: Buffer }[]> {
  return db.sorgu('SELECT sira, toplam, icerik FROM arkon_dosya_parcasi WHERE ozet = $1 AND yukleyen_id = $2 ORDER BY sira', [ozet, kisiId]);
}

// Yarım kalmış yüklemeler bir gün sonra atılır.
export async function eskiParcalariSil(db: Db): Promise<void> {
  await db.sorgu("DELETE FROM arkon_dosya_parcasi WHERE zaman < now() - interval '1 day'");
}

const ILETI_KILIDI = "'arkon-ileti'";

// İletinin kimliği eklenirken alınır, satır işlem kesinleşince görünür. Kimliğin kilidi işlem bitene kadar durur: okuyan, eksik kimliğin
// yolda mı geri alınmış mı olduğunu bundan anlar (bekleyenIleti).
export async function iletiEkle(db: Db, kaynak: string, govde: unknown): Promise<void> {
  await db.sorgu(
    `INSERT INTO arkon_ileti (kaynak, govde) VALUES ($1, $2) RETURNING ${eklenenKimlikKilidiSql(ILETI_KILIDI, 'id')}`,
    [kaynak, JSON.stringify(govde)],
  );
}

// Aralıkta kimliğini almış ama işlemi süren en küçük ileti; yoksa null. Kilit satır görünür olduktan sonra kalkar: kilidi kalkmış kimliğin
// satırını, bundan sonra alınan görüntü görür. Bu yüzden iletiler bundan sonra ve ayrı görüntüyle okunur (uç `txDisi`).
export async function bekleyenIleti(db: Db, son: number, tavan: number): Promise<number | null> {
  const satir = await db.tek<{ id: number | null }>(
    `SELECT min(k.id)::float8 AS id FROM generate_series($1::bigint + 1, $2::bigint) AS k(id)
      WHERE NOT EXISTS (SELECT 1 FROM arkon_ileti i WHERE i.id = k.id) AND ${eklenenKimlikKilitliSql(ILETI_KILIDI, 'k.id')}`,
    [son, tavan],
  );
  return satir?.id ?? null;
}

// Budama ileti eklerken yapılmaz: kayıt işleminin ortasındaki DELETE eşzamanlı kayıtları aynı satırlarda birbirine bekletiyordu (yük testi).
export async function eskiIletileriSil(db: Db): Promise<void> {
  await db.sorgu(
    `WITH silinen AS (DELETE FROM arkon_ileti WHERE zaman < now() - interval '15 minutes' RETURNING id)
     INSERT INTO arkon_ileti_budama (tavan) SELECT max(id) FROM silinen HAVING count(*) > 0
     ON CONFLICT (tek) DO UPDATE SET tavan = GREATEST(arkon_ileti_budama.tavan, excluded.tavan)`,
  );
}

// İleti aralığı: kalan en küçük ve en büyük kimlik (boşsa null), sayacın son değeri (hiç ileti yoksa 0) ve budanan en büyük kimlik (yoksa 0).
export async function iletiAraligi(db: Db): Promise<IletiAraligi> {
  const satir = await db.tek<IletiAraligi>(
    `SELECT min(id)::float8 AS taban, max(id)::float8 AS tavan,
            coalesce(pg_sequence_last_value(pg_get_serial_sequence('arkon_ileti', 'id')::regclass), 0)::float8 AS sayac,
            coalesce((SELECT tavan FROM arkon_ileti_budama), 0)::float8 AS budanan
       FROM arkon_ileti`,
  );
  return satir ?? { taban: null, tavan: null, sayac: 0, budanan: 0 };
}

export const AZAMI_ILETI = 500;

export function iletiler(
  db: Db, son: number, tavan: number, kaynak: string | null,
): Promise<{ id: number; govde: Record<string, unknown> }[]> {
  return db.sorgu(
    `SELECT id::float8 AS id, govde FROM arkon_ileti
      WHERE id > $1 AND id <= $2 AND ($3::text IS NULL OR kaynak <> $3)
      ORDER BY id LIMIT ${AZAMI_ILETI}`,
    [son, tavan, kaynak],
  );
}

// Geçici olmayan hata: deneme sayılır; sınıra ulaşan satır "hatali" olur (yeniden denenmez). Sonucu döner.
export async function yansimaGeciciOlmayan(db: Db, id: number, ozet: string, sinir: number): Promise<string> {
  const satir = await db.tek<{ sonuc: string }>(
    `UPDATE arkon_tmi_yansima SET deneme = deneme + 1, son_hata = $2, son_deneme = now(),
            sonuc = CASE WHEN deneme + 1 >= $3 THEN 'hatali' ELSE sonuc END,
            neden = CASE WHEN deneme + 1 >= $3 THEN $2 ELSE neden END
      WHERE id = $1 RETURNING sonuc`,
    [id, ozet, sinir],
  );
  return satir?.sonuc ?? 'bekliyor';
}

// TMI'ye yazılamayan kayıtlar (#243): yazılan dışındaki yansımalar, en yeni önce.
// Konum süzgeci kayıt listesindekiyle aynıdır (kayitlar): yasak kodu taşıyan satır dönmez; kısıtlı kişide satır izinli kodlardan birini taşımalıdır.
const KONUM_KOSULU = `NOT coalesce(k.is_merkezi = ANY($2::text[]), false) AND NOT coalesce(k.makine = ANY($3::text[]), false)
    AND NOT coalesce(k.govde->>'mc' = ANY($4::text[]), false)
    AND ($5::boolean IS NOT TRUE OR coalesce(k.is_merkezi = ANY($6::text[]), false) OR coalesce(k.makine = ANY($7::text[]), false)
         OR coalesce(k.govde->>'mc' = ANY($8::text[]), false))`;
// Gizli tür (#199 3. tur, TA2): kurallar dizisi (kod, sonuç, önek) parametredir; tür ifadesi her satır için ilk eşleşen kodu verir.
const GIZLI_TUR = `(SELECT g.kod FROM unnest($9::text[], $10::text[], $11::text[]) WITH ORDINALITY AS g(kod, sonuc, onek, sira)
    WHERE y.sonuc = g.sonuc AND (g.onek IS NULL OR starts_with(coalesce(y.neden, ''), g.onek)) ORDER BY g.sira LIMIT 1)`;
const YANSIMA_KAYNAGI = `FROM arkon_tmi_yansima y JOIN arkon_kayit k ON k.id = y.kayit_id
  WHERE y.sonuc <> 'yazildi' AND ($1::text IS NULL OR y.sonuc = $1) AND ${KONUM_KOSULU}`;
const YANSIMA_SUZGECI = `${YANSIMA_KAYNAGI} AND ($12::boolean OR ${GIZLI_TUR} IS NULL)`;

export interface KonumKodlari { merkez: readonly string[]; istasyon: readonly string[]; makine: readonly string[] }
export interface GizliKural { kod: string; sonuc: string; onek: string | null }
export interface YansimaSuzgeci { sonuc: string | null; yasak: KonumKodlari; izinli: KonumKodlari | null; gizli: readonly GizliKural[]; gizlileriGoster: boolean }

const yansimaParametreleri = (s: YansimaSuzgeci): unknown[] => [
  s.sonuc, s.yasak.merkez, s.yasak.istasyon, s.yasak.makine, s.izinli !== null, s.izinli?.merkez ?? [], s.izinli?.istasyon ?? [], s.izinli?.makine ?? [],
  s.gizli.map((g) => g.kod), s.gizli.map((g) => g.sonuc), s.gizli.map((g) => g.onek), s.gizlileriGoster,
];

export interface YansimaListeSatiri {
  id: number; sonuc: string; neden: string | null; son_hata: string | null; deneme: number; zaman: string; son_deneme: string | null;
  emir_id: number | null; tur: string; cid: string; kayit_zamani: string; paket_id: string | null; emir_no: string | null; gizli_tur: string | null;
}

export const YANSIMA_SAYIM_SQL = `SELECT count(*)::int AS toplam ${YANSIMA_SUZGECI}`;
export const yansimaSayimParametreleri = yansimaParametreleri;

export async function yansimaSay(db: Db, suzgec: YansimaSuzgeci): Promise<number> {
  return (await db.tek<{ toplam: number }>(YANSIMA_SAYIM_SQL, yansimaParametreleri(suzgec)))?.toplam ?? 0;
}

// Gizli tür başına satır sayısı; gösterme seçiminden bağımsızdır (durum süzgeci ve veri kapsamı uygulanır).
export async function gizliYansimaSayilari(db: Db, suzgec: YansimaSuzgeci): Promise<Map<string, number>> {
  const satirlar = await db.sorgu<{ kod: string; adet: number }>(
    `SELECT t.kod, count(*)::int AS adet FROM (SELECT ${GIZLI_TUR} AS kod ${YANSIMA_KAYNAGI}) t WHERE t.kod IS NOT NULL GROUP BY t.kod`,
    yansimaParametreleri(suzgec).slice(0, 11),
  );
  return new Map(satirlar.map((s) => [s.kod, s.adet]));
}

export function yansimalar(db: Db, suzgec: YansimaSuzgeci, dilim: Dilim): Promise<YansimaListeSatiri[]> {
  return db.sorgu<YansimaListeSatiri>(
    `SELECT y.id::float8 AS id, y.sonuc, y.neden, y.son_hata, y.deneme, ${zamanMetni('y.zaman')} AS zaman, ${zamanMetni('y.son_deneme')} AS son_deneme,
            y.emir_id, k.tur, k.cid, ${zamanMetni('k.zaman')} AS kayit_zamani, k.paket_id, k.emir_no, ${GIZLI_TUR} AS gizli_tur
     ${YANSIMA_SUZGECI} ORDER BY y.id DESC LIMIT $13 OFFSET $14`,
    [...yansimaParametreleri(suzgec), dilim.sinir, dilim.atla],
  );
}

// 4248 G4: Üretim akışının terminal satırları: listeyle aynı süzgeç (kapsam, gizli türler gösterilmez), kaydın anı pencere içinde, en yeni
// `sinir` satır. Gövde dönmez; kişi kaydın kişisidir (akış yazılan kaydın kişisini de gösterir).
export interface YansimaAkisSatiri {
  id: number; sonuc: string; neden: string | null; son_hata: string | null; emir_id: number | null; emir_no: string | null; tur: string;
  istasyon_id: number | null; istasyon_kodu: string | null; makine_kodu: string | null; kisi_id: number; zaman: string;
  imlec_ani: string; imlec_id: string;
}
// 4276: pencere ($13 bas dahil, $14 bit hariç; Tümü'de boş), imleçten sonrası ($15 an, $16 kimlik metni), en yeni $17 satır, $18 emir kapsamı (5425). Sıra ve imleç
// akışın öteki kaynaklarıyla aynı kalıptır (an, kimlik metni bayt sırasıyla, azalan; uretim-emirleri AKIS_KOLU).
export function yansimaPenceresi(db: Db, suzgec: YansimaSuzgeci, p: UretimAkisiPenceresi): Promise<YansimaAkisSatiri[]> {
  return db.sorgu<YansimaAkisSatiri>(
    `SELECT y.id::float8 AS id, y.sonuc, y.neden, y.son_hata, y.emir_id, k.emir_no, k.tur, k.istasyon_id, k.makine AS istasyon_kodu, k.govde->>'mc' AS makine_kodu, k.kisi_id,
            ${zamanMetni('k.zaman')} AS zaman, to_char(k.zaman AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS imlec_ani, y.id::text AS imlec_id
     ${YANSIMA_SUZGECI}
       AND ($18::int IS NULL OR y.emir_id = $18::int)
       AND k.zaman IS NOT NULL AND ($13::timestamptz IS NULL OR k.zaman >= $13::timestamptz) AND ($14::timestamptz IS NULL OR k.zaman < $14::timestamptz)
       AND ($15::timestamptz IS NULL OR k.zaman < $15::timestamptz OR (k.zaman = $15::timestamptz AND (y.id::text) COLLATE "C" < $16::text))
     ORDER BY k.zaman DESC, (y.id::text) COLLATE "C" DESC LIMIT $17`,
    [...yansimaParametreleri(suzgec), p.bas, p.bit, p.imlec?.an ?? null, p.imlec?.id ?? null, p.sinir, p.emir?.id ?? null],
  );
}

export interface YenidenDenenecek { id: number; sonuc: string; emir_id: number | null; kayit_id: number; tur: string }

// Yeniden kuyruğa alınacak satırı işlem sonuna kadar kilitler (eşzamanlı ikinci istek bekler, sonra güncel sonucu görür). Konum süzgeci listedekiyle
// aynıdır: kişinin listede göremediği satır dönmez.
export function yansimaKilitle(db: Db, id: number, yasak: KonumKodlari, izinli: KonumKodlari | null): Promise<YenidenDenenecek | null> {
  return db.tek<YenidenDenenecek>(
    `SELECT y.id::float8 AS id, y.sonuc, y.emir_id, y.kayit_id::float8 AS kayit_id, k.tur
       FROM arkon_tmi_yansima y JOIN arkon_kayit k ON k.id = y.kayit_id
      WHERE y.id = $1 AND ${KONUM_KOSULU} FOR UPDATE OF y`,
    [id, ...yansimaParametreleri({ sonuc: null, yasak, izinli, gizli: [], gizlileriGoster: true }).slice(1, 8)],
  );
}

// Kişinin kendi sayım kaydının yansıması (3167 b): yalnız kaydın kişisi bulur (başkasının kaydı yok sayılır), konum süzgeci listedekiyle aynıdır.
// Satır işlem sonuna kadar kilitlenir: eşzamanlı ikinci istek ilkinin sonucunu görür.
export interface KendiSayimi { id: number; sonuc: string; emir_id: number | null; kayit_id: number; tur: string; zaman: Date; paket_id: string | null; tur_kodu: string | null }
export function kendiSayimiKilitle(db: Db, cid: string, kisiId: number, yasak: KonumKodlari, izinli: KonumKodlari | null): Promise<KendiSayimi | null> {
  return db.tek<KendiSayimi>(
    `SELECT y.id::float8 AS id, y.sonuc, y.emir_id, y.kayit_id::float8 AS kayit_id, k.tur, k.zaman, k.paket_id, k.govde->>'kind' AS tur_kodu
       FROM arkon_tmi_yansima y JOIN arkon_kayit k ON k.id = y.kayit_id
      WHERE k.cid = $1 AND k.tur = 'counts' AND y.kisi_id = $9 AND ${KONUM_KOSULU} FOR UPDATE OF y`,
    [cid, ...yansimaParametreleri({ sonuc: null, yasak, izinli, gizli: [], gizlileriGoster: true }).slice(1, 8), kisiId],
  );
}

// Aynı emirde ve pakette, aynı türde bu kayıttan sonra yazılmış ya da sırada bekleyen sayım var mı (kim saydığına bakılmaz).
export async function sonradanSayildi(db: Db, emirId: number, kayitId: number, paketId: string | null, turKodu: string | null): Promise<boolean> {
  return (await db.tek<{ var: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM arkon_tmi_yansima y JOIN arkon_kayit k ON k.id = y.kayit_id
                     WHERE y.emir_id = $1 AND y.kayit_id > $2 AND y.sonuc IN ('yazildi', 'bekliyor') AND k.tur = 'counts'
                       AND k.paket_id IS NOT DISTINCT FROM $3 AND k.govde->>'kind' IS NOT DISTINCT FROM $4) AS var`,
    [emirId, kayitId, paketId, turKodu],
  ))?.var === true;
}

// Reddedilmiş sayım satırını yeni gibi kuyruğa alır; yalnız "reddedildi" sayım satırına dokunur ("hatali" yolu ayrıdır: yansimaYenidenKuyruga).
export async function reddedilenSayimiKuyruga(db: Db, id: number): Promise<boolean> {
  const satir = await db.tek<{ id: number }>(
    `UPDATE arkon_tmi_yansima y SET sonuc = 'bekliyor', son_hata = NULL, neden = NULL, son_deneme = NULL
       FROM arkon_kayit k
      WHERE y.id = $1 AND k.id = y.kayit_id AND k.tur = 'counts' AND y.sonuc = 'reddedildi' AND y.emir_id IS NOT NULL RETURNING y.id::float8 AS id`, [id]);
  return satir !== null;
}

// Aynı emrin bu kayıttan sonraki durum kayıtlarından biri TMI'ye yazıldı mı.
export async function sonrakiDurumYazildi(db: Db, emirId: number, kayitId: number): Promise<boolean> {
  return (await db.tek<{ var: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM arkon_tmi_yansima y JOIN arkon_kayit k ON k.id = y.kayit_id
                     WHERE y.emir_id = $1 AND y.kayit_id > $2 AND y.sonuc = 'yazildi' AND k.tur = 'events') AS var`,
    [emirId, kayitId],
  ))?.var === true;
}

// "hatali" satırı yeni gibi kuyruğa alır (deneme sayacı sıfırlanır); başka sonuçtaki satıra dokunmaz.
export async function yansimaYenidenKuyruga(db: Db, id: number): Promise<boolean> {
  const satir = await db.tek<{ id: number }>(
    `UPDATE arkon_tmi_yansima SET sonuc = 'bekliyor', deneme = 0, son_hata = NULL, neden = NULL, son_deneme = NULL
      WHERE id = $1 AND sonuc = 'hatali' RETURNING id::float8 AS id`, [id]);
  return satir !== null;
}

export function yansimaSonucu(db: Db, id: number): Promise<{ sonuc: string; neden: string | null; son_hata: string | null } | null> {
  return db.tek('SELECT sonuc, neden, son_hata FROM arkon_tmi_yansima WHERE id = $1', [id]);
}

// Çağrının aşama kayıtları, yazılış sırasıyla (son 30 gün: tür ve zaman dizini kullanılır).
export function cagriAsamalari(db: Db, cagri: string): Promise<{ cid: string | null; asama: string | null; kisiId: number; zaman: Date; govde: Record<string, unknown> }[]> {
  return db.sorgu(
    `SELECT govde->>'cid' AS cid, govde->>'phase' AS asama, kisi_id AS "kisiId", zaman, govde FROM arkon_kayit
      WHERE tur = 'calls' AND zaman > now() - interval '30 days' AND govde->>'callId' = $1 ORDER BY id`, [cagri]);
}

// Çağrıyı açan kişi: aynı çağrı kimlikli "open" aşamalı çağrı kaydının kişisi (kişi sunucuda oturumdan yazılır). Son 30 gün: tür ve zaman dizini kullanılır.
export async function cagriAcan(db: Db, cagri: string): Promise<number | null> {
  const satir = await db.tek<{ kisi_id: number }>(
    `SELECT kisi_id FROM arkon_kayit WHERE tur = 'calls' AND zaman > now() - interval '30 days'
        AND govde->>'callId' = $1 AND govde->>'phase' = 'open' ORDER BY id LIMIT 1`, [cagri]);
  return satir?.kisi_id ?? null;
}

// Parçanın şimdiye dek sayılan sağlam adedi (düzeltmeler dahil). Aynı kimlikle (cid) yeniden gelen satır sayılmaz: tekrar gönderim kendini aşmasın.
// Tam sayı olmayan fark TMI'ye yansımaz (kurallar `sayimKomutu`), burada da sayılmaz.
// İlk parça kapısı da paketin sayımını bununla okur (servis.ts `ilkParcaKapisi`).
export const PARCA_SAGLAMI_SQL = `SELECT coalesce(sum((govde->>'delta')::int), 0)::int AS adet FROM arkon_kayit
     WHERE tur = 'counts' AND paket_id = $1 AND govde->>'kind' = 'good' AND govde->>'delta' ~ '^-?[0-9]{1,9}$' AND ($2::text IS NULL OR cid <> $2)`;

export async function parcaSaglami(db: Db, paketId: string, haricCid: string | null): Promise<number> {
  const satir = await db.tek<{ adet: number }>(PARCA_SAGLAMI_SQL, [paketId, haricCid]);
  return satir?.adet ?? 0;
}

// 5682: emir sayfasından kabul edilen lotun sayımı (kaydının kimliği); yoksa null.
export async function emirdenKabulSayimi(db: Db, paketId: string): Promise<string | null> {
  return (await db.tek<{ cid: string }>("SELECT cid FROM arkon_kayit WHERE tur = 'counts' AND paket_id = $1 AND govde->>'emirdenKabul' = 'true' LIMIT 1", [paketId]))?.cid ?? null;
}
export async function sayimYansimasi(db: Db, cid: string): Promise<{ sonuc: string; neden: string | null } | null> {
  return db.tek("SELECT y.sonuc, y.neden FROM arkon_tmi_yansima y JOIN arkon_kayit k ON k.id = y.kayit_id AND k.zaman = y.kayit_zaman WHERE k.tur = 'counts' AND k.cid = $1", [cid]);
}

// Paketin son sağlam sayımı: sunucunun yazdığı düzeltme satırı aynı istasyona ve iş merkezine düşer. Sayımı olmayan pakette null.
export async function sonSaglamKaydi(db: Db, paketId: string): Promise<(KonumKimlikleri & { govde: Record<string, unknown> }) | null> {
  return db.tek(
    `SELECT istasyon_id AS "istasyonId", is_merkezi_id AS "isMerkeziId", govde FROM arkon_kayit
      WHERE tur = 'counts' AND paket_id = $1 AND govde->>'kind' = 'good' ORDER BY zaman DESC, id DESC LIMIT 1`, [paketId]);
}

// 5682: paketlerin sayılanı (sağlam ve hurda, düzeltmeler dahil); sayımı olmayan paket haritada yoktur.
export async function paketSayilanlari(db: Db, paketIdler: readonly string[]): Promise<Map<string, number>> {
  if (paketIdler.length === 0) return new Map();
  return new Map((await db.sorgu<{ paketId: string; adet: number }>(
    `SELECT paket_id AS "paketId", GREATEST(sum((govde->>'delta')::int), 0)::int AS adet FROM arkon_kayit
      WHERE tur = 'counts' AND paket_id = ANY($1::text[]) AND govde->>'kind' IN ('good', 'scrap') AND govde->>'delta' ~ '^-?[0-9]{1,9}$' GROUP BY paket_id`, [paketIdler]))
    .map((s) => [s.paketId, s.adet]));
}

// 4823: paketin terminalde sayılan sağlam ve hurdası (düzeltmeler dahil).
export async function paketSayilani(db: Db, paketId: string): Promise<{ saglam: number; hurda: number }> {
  const satir = await db.tek<{ saglam: number; hurda: number }>(
    `SELECT GREATEST(coalesce(sum((govde->>'delta')::int) FILTER (WHERE govde->>'kind' = 'good'), 0), 0)::int AS saglam,
            GREATEST(coalesce(sum((govde->>'delta')::int) FILTER (WHERE govde->>'kind' = 'scrap'), 0), 0)::int AS hurda
       FROM arkon_kayit WHERE tur = 'counts' AND paket_id = $1 AND govde->>'delta' ~ '^-?[0-9]{1,9}$'`, [paketId]);
  return satir ?? { saglam: 0, hurda: 0 };
}

// 5682: kontrol lotlarının karar ve sayımı; ikisi de olmayan paket haritada yoktur.
export async function lotPaketiKayitlari(db: Db, paketler: readonly string[]): Promise<Map<string, { kararli: boolean; kabul: boolean; saglam: number; hurda: number }>> {
  if (paketler.length === 0) return new Map();
  const satirlar = await db.sorgu<{ kimlik: string; kararli: boolean; kabul: boolean; saglam: number; hurda: number }>(
    `SELECT p.kimlik, coalesce(b.govde #>> '{lotKarari,kayit,karar}' IN ('Kabul', 'Ret'), false) AS kararli,
            coalesce(b.govde #>> '{lotKarari,kayit,karar}' = 'Kabul', false) AS kabul, coalesce(s.saglam, 0) AS saglam, coalesce(s.hurda, 0) AS hurda
       FROM unnest($1::text[]) p(kimlik)
       LEFT JOIN arkon_belge b ON b.depo = 'results' AND b.kimlik = p.kimlik
       LEFT JOIN LATERAL (
         SELECT GREATEST(sum((govde->>'delta')::int) FILTER (WHERE govde->>'kind' = 'good'), 0)::int AS saglam,
                GREATEST(sum((govde->>'delta')::int) FILTER (WHERE govde->>'kind' = 'scrap'), 0)::int AS hurda
           FROM arkon_kayit WHERE tur = 'counts' AND paket_id = p.kimlik AND govde->>'delta' ~ '^-?[0-9]{1,9}$') s ON true`, [[...paketler]]);
  return new Map(satirlar.filter((x) => x.kararli || x.saglam > 0 || x.hurda > 0).map(({ kimlik, ...k }) => [kimlik, k]));
}
// Operasyonun terminaldeki izi: ölçüm, sayım, karar, istenmiş numune. Lotlara bölme ve birleştirme iz varken yapılmaz; başlatma ve duruş iz sayılmaz.
export async function adimPaketIziVarMi(db: Db, isEmriPaketi: string): Promise<boolean> {
  const satir = await db.tek<{ var: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM arkon_kayit WHERE tur IN ('counts', 'meas') AND (paket_id = $1 OR paket_id LIKE $1 || '-p%'))
         OR EXISTS (SELECT 1 FROM arkon_belge WHERE depo = 'requests' AND (govde->>'pkgId' = $1 OR govde->>'pkgId' LIKE $1 || '-p%'))
         OR EXISTS (SELECT 1 FROM arkon_belge WHERE depo = 'results' AND (kimlik = $1 OR kimlik LIKE $1 || '-p%')
                     AND (govde ? 'lotKarari' OR coalesce(govde->'meas', '{}'::jsonb) NOT IN ('{}'::jsonb, 'null'::jsonb))) AS var`, [isEmriPaketi]);
  return satir?.var === true;
}

// Bölünmüş işin paylarının kabul edilmiş son olayı (5438): CORE'un reddettiği ve henüz işlemediği kayıt sayılmaz, CORE'da karşılığı olmayan
// sayılır. `secilen` ve `varsayilan` payın kabul edilmiş son başlatmasında seçilen makine ve terminalin o andaki iş makinesidir. Olayı olmayan
// pay listede yoktur.
const KABUL_EDILEN = `arkon_kayit k LEFT JOIN arkon_tmi_yansima y ON y.kayit_id = k.id
     WHERE k.tur = 'events' AND coalesce(y.sonuc, '') NOT IN ('reddedildi', 'bekliyor', 'hatali')`;
const PAY_KAYITLARI_SQL = `SELECT s.paket_id AS "paketId", s.durum, s.kisi_id AS "kisiId", s.neden, b.secilen, b.varsayilan FROM (
    SELECT DISTINCT ON (k.paket_id) k.paket_id, k.govde->>'state' AS durum, k.kisi_id, y.neden FROM ${KABUL_EDILEN} AND k.paket_id = ANY($1::text[])
     ORDER BY k.paket_id, k.id DESC) s
  LEFT JOIN LATERAL (
    SELECT k.govde->'mcs'->>0 AS secilen, k.govde->>'mc' AS varsayilan FROM ${KABUL_EDILEN} AND k.paket_id = s.paket_id AND k.govde->>'state' = 'running'
     ORDER BY k.id DESC LIMIT 1) b ON true`;
export interface PayKaydiSatiri { paketId: string; durum: string | null; kisiId: number | null; neden: string | null; secilen: string | null; varsayilan: string | null }
export const payKayitlari = (db: Db, paketler: readonly string[]): Promise<PayKaydiSatiri[]> => db.sorgu<PayKaydiSatiri>(PAY_KAYITLARI_SQL, [[...paketler]]);

// Paketlerden en son bitirileni. Sonuç belgesinin sürümü bunu söylemez: bitişten sonraki karar, not ve ölçüm de onu yeniler.
export const sonBitirilenPaket = async (db: Db, paketler: readonly string[]): Promise<string | null> =>
  (await db.tek<{ paketId: string }>(`SELECT k.paket_id AS "paketId" FROM ${KABUL_EDILEN} AND k.paket_id = ANY($1::text[]) AND k.govde->>'state' = 'done' ORDER BY k.id DESC LIMIT 1`, [[...paketler]]))?.paketId ?? null;

export async function payPaketleri(db: Db, onek: string): Promise<string[]> {
  return (await db.sorgu<{ paketId: string }>("SELECT DISTINCT paket_id AS \"paketId\" FROM arkon_kayit WHERE tur = 'events' AND paket_id LIKE $1 || '%'", [onek])).map((k) => k.paketId);
}

export const PAKET_ISTEKLERI_SQL = "SELECT govde FROM arkon_belge WHERE depo = 'requests' AND govde->>'pkgId' = $1";

// 798: Kalite Merkezi kararı beklenen açık numune istekleri (KM numunesi ya da ilk parça damgası olan). Satır kilitlenir; terminalin o an
// yazdığı istek atlanır, sonraki turda gelir. Dizin açık isteklerle sınırlıdır (göç 20261027065000).
export const KM_ACIK_ISTEKLER_SQL = `SELECT kimlik, govde, surum::float8 AS surum, degistiren_id AS "degistirenId" FROM arkon_belge
  WHERE depo = 'requests' AND govde->>'status' IN ('waiting', 'measuring') AND (govde ? 'kmNumune' OR govde->>'ilkParca' = 'true')
  ORDER BY degisti LIMIT $1 FOR UPDATE SKIP LOCKED`;
export function kmAcikIstekler(db: Db, sinir: number): Promise<{ kimlik: string; govde: Record<string, unknown>; surum: number; degistirenId: number }[]> {
  return db.sorgu(KM_ACIK_ISTEKLER_SQL, [sinir]);
}

// Açık isteklerin Kalite Merkezi numuneleri; koşul KM_ACIK_ISTEKLER_SQL ile aynı dizini kullanır.
export const ACIK_NUMUNE_ISTEKLERI_SQL = `SELECT (govde->>'kmNumune')::int AS "numuneId", coalesce(govde->>'ilkParca', '') = 'true' AS "ilkParca" FROM arkon_belge
  WHERE depo = 'requests' AND govde->>'status' IN ('waiting', 'measuring') AND (govde ? 'kmNumune' OR govde->>'ilkParca' = 'true')
    AND govde->>'kmNumune' ~ '^[0-9]{1,9}$'`;
export function acikNumuneIstekleri(db: Db): Promise<{ numuneId: number; ilkParca: boolean }[]> {
  return db.sorgu(ACIK_NUMUNE_ISTEKLERI_SQL);
}

// Adımın ve bölündüyse parçalarının paketlerinden, Kalite Merkezi numunesi istenmiş olanlar.
export async function numuneliAdimPaketleri(db: Db, isEmriPaketleri: readonly string[]): Promise<{ adimPaketi: string; paketId: string }[]> {
  return db.sorgu(
    `SELECT DISTINCT p."adimPaketi", b.govde->>'pkgId' AS "paketId"
       FROM arkon_belge b CROSS JOIN LATERAL (SELECT regexp_replace(b.govde->>'pkgId', '-p[0-9]{1,4}$', '') AS "adimPaketi") p
      WHERE b.depo = 'requests' AND b.govde ? 'kmNumune' AND p."adimPaketi" = ANY($1::text[])`, [isEmriPaketleri]);
}

export async function paketIstekleri(db: Db, paketId: string): Promise<unknown[]> {
  const satirlar = await db.sorgu<{ govde: unknown }>(PAKET_ISTEKLERI_SQL, [paketId]);
  return satirlar.map((s) => s.govde);
}

export interface SonOlaySatiri {
  id: number;
  tur: ArkonKayitTuru;
  zaman: Date;
  istasyon_kodu: string | null;
  istasyon_id: number | null;
  emir_no: string | null;
  kisi_id: number;
}

// Değişiklik günlüğü (audit) olay değildir. `sonraId` eklenme sırasıdır: çevrimdışı kuyruktan geç gelen satırın zamanı eskidir, kimliği yenidir.
// `isMerkezleri` kapsam süzgecidir (`kapsamSuzgeci`): null sınırsız; iş merkezi çözülemeyen kayıt kimsenin kapsamı dışında değildir.
export function sonOlaylar(
  db: Db, sonra: Date | null, sonraId: number | null, sinir: number, isMerkezleri: number[] | null = null,
): Promise<SonOlaySatiri[]> {
  return db.sorgu<SonOlaySatiri>(
    `SELECT id::float8 AS id, tur, zaman, makine AS istasyon_kodu, istasyon_id, emir_no, kisi_id FROM arkon_kayit
     WHERE tur IN ('events', 'counts', 'meas', 'calls') AND ($1::timestamptz IS NULL OR zaman > $1) AND ($2::bigint IS NULL OR id > $2)
       AND ($4::int[] IS NULL OR is_merkezi_id IS NULL OR is_merkezi_id = ANY($4::int[]))
     ORDER BY id DESC LIMIT $3`,
    [sonra, sonraId, sinir, isMerkezleri],
  );
}

/* ---------------- Üretim anomalisi gün kaydı (kart #1306) ---------------- */

export type AnomaliKirilimi = 'istasyon' | 'makine' | 'kisi' | 'is_emri';

export interface AnomaliGunuSatiri {
  tarih: string;
  durum: 'acik' | 'kesin';
}

export interface AnomaliKayitSatiri {
  tarih: string;
  kirilim: AnomaliKirilimi;
  kimlik: number;
  istasyonId: number | null;
  kaynakTur: 'makine' | 'kisi' | null;
  kaynakId: number | null;
  beklenen: number | null;
  uretilen: number | null;
  hurda: number | null;
  standartSn: number | null;
  calisilanSn: number | null;
  isaret: boolean | null;
}

export function anomaliGunleri(db: Db, bas: string, bit: string): Promise<AnomaliGunuSatiri[]> {
  return db.sorgu<AnomaliGunuSatiri>(
    'SELECT tarih::text AS tarih, durum FROM arkon_anomali_gunu WHERE tarih BETWEEN $1::date AND $2::date ORDER BY tarih', [bas, bit]);
}

export async function anomaliSatirlari(db: Db, bas: string, bit: string, kirilimlar: readonly AnomaliKirilimi[]): Promise<AnomaliKayitSatiri[]> {
  const satirlar = await db.sorgu<Omit<AnomaliKayitSatiri, 'beklenen'> & { beklenen: string | null }>(
    `SELECT tarih::text AS tarih, kirilim, kimlik, istasyon_id AS "istasyonId", kaynak_tur AS "kaynakTur", kaynak_id AS "kaynakId",
            beklenen::text AS beklenen, uretilen, hurda, standart_sn AS "standartSn", calisilan_sn AS "calisilanSn", isaret
       FROM arkon_anomali_satiri WHERE tarih BETWEEN $1::date AND $2::date AND kirilim = ANY($3::text[])
      ORDER BY tarih, kirilim, kimlik`,
    [bas, bit, [...kirilimlar]],
  );
  return satirlar.map((r) => ({ ...r, beklenen: r.beklenen === null ? null : Number(r.beklenen) }));
}

// Açık gün yazılır ya da yenilenir; kesinleşmiş gün bu yazmayla değişmez (koşul ve tetikleyici).
export async function anomaliGunuAc(
  db: Db, g: { tarih: string; hesaplama: string; girisYokDk: number | null; adetToleransYuzde: number | null },
): Promise<boolean> {
  const satir = await db.tek<{ tarih: string }>(
    `INSERT INTO arkon_anomali_gunu (tarih, durum, hesaplama, giris_yok_dk, adet_tolerans_yuzde) VALUES ($1::date, 'acik', $2::timestamptz, $3, $4)
     ON CONFLICT (tarih) DO UPDATE SET hesaplama = EXCLUDED.hesaplama, giris_yok_dk = EXCLUDED.giris_yok_dk, adet_tolerans_yuzde = EXCLUDED.adet_tolerans_yuzde
       WHERE arkon_anomali_gunu.durum = 'acik'
     RETURNING tarih::text AS tarih`,
    [g.tarih, g.hesaplama, g.girisYokDk, g.adetToleransYuzde],
  );
  return satir !== null;
}

export async function anomaliSatirlariYenile(db: Db, tarih: string, satirlar: readonly AnomaliKayitSatiri[]): Promise<void> {
  await db.sorgu('DELETE FROM arkon_anomali_satiri WHERE tarih = $1::date', [tarih]);
  if (satirlar.length === 0) return;
  await db.sorgu(
    `INSERT INTO arkon_anomali_satiri (tarih, kirilim, kimlik, istasyon_id, kaynak_tur, kaynak_id, beklenen, uretilen, hurda, standart_sn, calisilan_sn, isaret)
     SELECT $1::date, r.kirilim, r.kimlik, r."istasyonId", r."kaynakTur", r."kaynakId", r.beklenen, r.uretilen, r.hurda, r."standartSn", r."calisilanSn", r.isaret
       FROM jsonb_to_recordset($2::jsonb) AS r (kirilim text, kimlik int, "istasyonId" int, "kaynakTur" text, "kaynakId" int, beklenen numeric, uretilen int,
                                               hurda int, "standartSn" int, "calisilanSn" int, isaret boolean)`,
    [tarih, JSON.stringify(satirlar)],
  );
}

export async function anomaliGunuKesinlestir(db: Db, tarih: string): Promise<void> {
  await db.sorgu("UPDATE arkon_anomali_gunu SET durum = 'kesin', kapanis = now() WHERE tarih = $1::date AND durum = 'acik'", [tarih]);
}

/* ---------------- Üretim anomalisi zaman olayları (kart 764) ---------------- */

export interface AnomaliOlayiSatiri {
  id: number;
  tur: AnomaliOlayTuru;
  isEmriId: number;
  uretimEmriId: number | null;
  emirNo: string | null;
  opNo: number | null;
  istasyonId: number | null;
  kaynakTur: 'makine' | 'kisi' | null;
  kaynakId: number | null;
  kayitId: number | null;
  planSurumu: number | null;
  planAni: string | null;
  tabanAni: string | null;
  tabanDakika: number | null;
  gercekAni: string | null;
  dakika: number;
  kokOlayId: number | null;
  acilis: string;
  guncelleme: string;
  kapanis: string | null;
  bildirim: string | null;
}

const OLAY_SUTUNLARI = `id::float8 AS id, tur, is_emri_id AS "isEmriId", uretim_emri_id AS "uretimEmriId", emir_no AS "emirNo", op_no AS "opNo",
  istasyon_id AS "istasyonId", kaynak_tur AS "kaynakTur", kaynak_id AS "kaynakId", kayit_id::float8 AS "kayitId", plan_surumu AS "planSurumu",
  ${zamanMetni('plan_ani')} AS "planAni", ${zamanMetni('taban_ani')} AS "tabanAni", taban_dakika::float8 AS "tabanDakika", ${zamanMetni('gercek_ani')} AS "gercekAni",
  dakika::float8 AS dakika, kok_olay_id::float8 AS "kokOlayId", ${zamanMetni('acilis')} AS acilis, ${zamanMetni('guncelleme')} AS guncelleme,
  ${zamanMetni('kapanis')} AS kapanis, ${zamanMetni('bildirim')} AS bildirim`;

// Yenileme için: verilen iş emirlerinin bütün olayları ve iş emri listede olmasa da açık olan her olay.
export function anomaliOlaylariYenilenecek(db: Db, isEmriIdleri: readonly number[]): Promise<AnomaliOlayiSatiri[]> {
  return db.sorgu<AnomaliOlayiSatiri>(
    `SELECT ${OLAY_SUTUNLARI} FROM arkon_anomali_olayi WHERE is_emri_id = ANY($1::int[]) OR kapanis IS NULL ORDER BY id`, [[...isEmriIdleri]]);
}

// Sayfa için: açık olaylar ve verilen andan sonra açılan ya da kapanan olaylar, yeniden eskiye; sınırlı.
export function anomaliOlaylariGoster(db: Db, sonra: string, sinir: number): Promise<AnomaliOlayiSatiri[]> {
  return db.sorgu<AnomaliOlayiSatiri>(
    `SELECT ${OLAY_SUTUNLARI} FROM arkon_anomali_olayi
      WHERE kapanis IS NULL OR kapanis >= $1::timestamptz OR acilis >= $1::timestamptz
      ORDER BY (kapanis IS NULL) DESC, dakika DESC, id DESC LIMIT $2`, [sonra, sinir]);
}

export type YeniAnomaliOlayi = Omit<AnomaliOlayiSatiri, 'id' | 'guncelleme' | 'bildirim'>;

export async function anomaliOlayiAc(db: Db, o: YeniAnomaliOlayi): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO arkon_anomali_olayi (tur, is_emri_id, uretim_emri_id, emir_no, op_no, istasyon_id, kaynak_tur, kaynak_id, kayit_id, plan_surumu,
       plan_ani, taban_ani, taban_dakika, gercek_ani, dakika, kok_olay_id, acilis, guncelleme, kapanis)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::timestamptz, $12::timestamptz, $13, $14::timestamptz, $15, $16, $17::timestamptz, $17::timestamptz, $18::timestamptz)
     RETURNING id::float8 AS id`,
    [o.tur, o.isEmriId, o.uretimEmriId, o.emirNo, o.opNo, o.istasyonId, o.kaynakTur, o.kaynakId, o.kayitId, o.planSurumu,
      o.planAni, o.tabanAni, o.tabanDakika, o.gercekAni, o.dakika, o.kokOlayId, o.acilis, o.kapanis],
  );
  return satir!.id;
}

// Bildirimin gittiği an bir kez yazılır.
export async function anomaliOlayiBildirildi(db: Db, id: number, an: string): Promise<void> {
  await db.sorgu('UPDATE arkon_anomali_olayi SET bildirim = $2::timestamptz WHERE id = $1 AND bildirim IS NULL', [id, an]);
}

// Yalnız açık olay güncellenir: kapanan olay bir daha değişmez. Plan anı ve açılış donmuştur, burada yazılmaz.
export async function anomaliOlayiGuncelle(
  db: Db, id: number, g: { dakika: number; tabanDakika: number | null; gercekAni: string | null; kokOlayId: number | null; guncelleme: string; kapanis: string | null },
): Promise<void> {
  await db.sorgu(
    `UPDATE arkon_anomali_olayi SET dakika = $2, taban_dakika = $3, gercek_ani = $4::timestamptz, kok_olay_id = $5, guncelleme = $6::timestamptz,
       kapanis = $7::timestamptz
      WHERE id = $1 AND kapanis IS NULL`,
    [id, g.dakika, g.tabanDakika, g.gercekAni, g.kokOlayId, g.guncelleme, g.kapanis],
  );
}

// 784 a: henüz olayı olmayan toplu sağlam girişleri. Aynı iş emrinin 5 saniye içindeki toplu satırları (sağlam ve hurda) tek giriştir; önceki
// giriş bundan önceki son sayımdır (3 günle sınırlı; yoksa null). Paket kimliği iş emri ya da parçasınındır (tmi-ie-<id>[-p<no>]).
export interface TopluSayimSatiri { kayitId: number; zaman: string; isEmriId: number; emirNo: string | null; adet: number; onceki: string | null }
const IS_EMRI_PAKETI = "substring(k.paket_id from '^tmi-ie-([0-9]+)(-p[0-9]+)?$')";
const AYNI_IS_EMRI = (t: string) => `${t}.paket_id ~ ('^tmi-ie-' || ${IS_EMRI_PAKETI} || '(-p[0-9]+)?$')`;
const OLUMLU_DELTA = (t: string) => `jsonb_typeof(${t}.govde->'delta') = 'number' AND (${t}.govde->>'delta')::numeric > 0`;
export function topluSayimlar(db: Db, sonra: string): Promise<TopluSayimSatiri[]> {
  return db.sorgu<TopluSayimSatiri>(
    `SELECT k.id::float8 AS "kayitId", ${zamanMetni('k.zaman')} AS zaman, ${IS_EMRI_PAKETI}::int AS "isEmriId", k.emir_no AS "emirNo",
            (SELECT sum((e.govde->>'delta')::numeric)::float8 FROM arkon_kayit e
              WHERE e.tur = 'counts' AND e.zaman BETWEEN k.zaman - interval '5 seconds' AND k.zaman + interval '5 seconds'
                AND e.govde->>'toplu' = 'true' AND ${OLUMLU_DELTA('e')} AND ${AYNI_IS_EMRI('e')}) AS adet,
            (SELECT ${zamanMetni('max(o.zaman)')} FROM arkon_kayit o
              WHERE o.tur = 'counts' AND o.zaman >= k.zaman - interval '3 days' AND o.zaman < k.zaman - interval '5 seconds' AND ${AYNI_IS_EMRI('o')}) AS onceki
       FROM arkon_kayit k
      WHERE k.tur = 'counts' AND k.zaman >= $1::timestamptz AND k.govde->>'toplu' = 'true' AND k.govde->>'kind' = 'good' AND ${OLUMLU_DELTA('k')}
        AND ${IS_EMRI_PAKETI} IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM arkon_anomali_olayi a WHERE a.tur = 'toplu-tutarsiz' AND a.kayit_id = k.id)
      ORDER BY k.zaman, k.id`, [sonra]);
}

// İş emrinin terminal durum kayıtları (çalışıyor, duraklatıldı, durdu...) aralıkta, aralık başındaki durumu veren son kayıt dahil.
export function isEmriDurumKayitlari(db: Db, isEmriId: number, bas: string, bit: string): Promise<{ zaman: string; durum: string | null }[]> {
  const ayni = "paket_id ~ ('^tmi-ie-' || $1::text || '(-p[0-9]+)?$')";
  return db.sorgu(
    `(SELECT ${zamanMetni('zaman')} AS zaman, govde->>'state' AS durum, zaman AS z FROM arkon_kayit
       WHERE tur = 'events' AND ${ayni} AND zaman <= $2::timestamptz AND zaman >= $2::timestamptz - interval '3 days' ORDER BY zaman DESC LIMIT 1)
     UNION ALL
     (SELECT ${zamanMetni('zaman')}, govde->>'state', zaman FROM arkon_kayit WHERE tur = 'events' AND ${ayni} AND zaman > $2::timestamptz AND zaman < $3::timestamptz)
     ORDER BY z`, [isEmriId, bas, bit]);
}

// Üretim Hazırlık kuyruk sırası (kart 527). Tablo küçüktür (açık işler kadar): paket okuması bütün satırları tek sorguda alır.
export interface KuyrukSirasiSatiri {
  isEmriId: number; parcaNo: number; istasyonId: number; sira: number; kisi: string; zaman: string;
}
export function kuyrukSiralari(db: Db): Promise<KuyrukSirasiSatiri[]> {
  return db.sorgu<KuyrukSirasiSatiri>(
    `SELECT s.is_emri_id AS "isEmriId", s.parca_no AS "parcaNo", s.istasyon_id AS "istasyonId", s.sira, k.ad AS kisi, ${zamanMetni('s.zaman')} AS zaman
       FROM arkon_kuyruk_sirasi s JOIN kisi k ON k.id = s.kisi_id`,
  );
}

// Aynı istasyonun iki sıralaması sırayla yürür: ikincisi birincinin yazdığı sırayı görür ve eski ekranı reddeder.
export async function kuyrukKilitle(db: Db, istasyonId: number): Promise<void> {
  await islemKilidiAl(db, 'arkon_kuyruk_sirasi', istasyonId);
}

// İstasyonun sırası baştan yazılır: listedeki işler 1'den numaralanır (başka istasyondaki eski satırları da buraya taşınır), listede olmayan
// satırları silinir.
export async function kuyrukSirasiYaz(
  db: Db, istasyonId: number, satirlar: readonly { isEmriId: number; parcaNo: number }[], surum: number, kisiId: number,
): Promise<void> {
  await db.sorgu(
    `DELETE FROM arkon_kuyruk_sirasi s
      WHERE s.istasyon_id = $1
        AND NOT EXISTS (SELECT 1 FROM unnest($2::int[], $3::int[]) AS y(is_emri_id, parca_no) WHERE y.is_emri_id = s.is_emri_id AND y.parca_no = s.parca_no)`,
    [istasyonId, satirlar.map((s) => s.isEmriId), satirlar.map((s) => s.parcaNo)],
  );
  await db.sorgu(
    `INSERT INTO arkon_kuyruk_sirasi (is_emri_id, parca_no, istasyon_id, sira, surum, kisi_id)
     SELECT y.is_emri_id, y.parca_no, $1, y.sira::int, $4, $5 FROM unnest($2::int[], $3::int[]) WITH ORDINALITY AS y(is_emri_id, parca_no, sira)
     ON CONFLICT (is_emri_id, parca_no) DO UPDATE
        SET istasyon_id = EXCLUDED.istasyon_id, sira = EXCLUDED.sira, surum = EXCLUDED.surum, kisi_id = EXCLUDED.kisi_id, zaman = now()`,
    [istasyonId, satirlar.map((s) => s.isEmriId), satirlar.map((s) => s.parcaNo), surum, kisiId],
  );
}

export function kuyrukSirasiSil(db: Db, istasyonId: number): Promise<{ isEmriId: number; parcaNo: number }[]> {
  return db.sorgu('DELETE FROM arkon_kuyruk_sirasi WHERE istasyon_id = $1 RETURNING is_emri_id AS "isEmriId", parca_no AS "parcaNo"', [istasyonId]);
}

// Saha ataması (kart 3784): işin bugünkü ataması son olayıdır; son olayı "plana-don" olan iş planın yerindedir. Tablo açık işler kadar küçüktür.
// parcaNo 0 bütün iş emrinin, 0'dan büyükse bölünmüş işin o parçasının atamasıdır.
export interface SahaAtamasiSatiri {
  isEmriId: number; parcaNo: number; tur: 'makine' | 'kisi'; id: number; neden: string; aciklama: string | null; kisi: string; zaman: string;
}
export function sahaAtamalari(db: Db, isEmriIdleri?: readonly number[]): Promise<SahaAtamasiSatiri[]> {
  return db.sorgu<SahaAtamasiSatiri>(
    `SELECT s.is_emri_id AS "isEmriId", s.parca_no AS "parcaNo", s.kaynak_tur AS tur, s.kaynak_id AS id, s.neden, s.aciklama, k.ad AS kisi, ${zamanMetni('s.zaman')} AS zaman
       FROM (SELECT DISTINCT ON (is_emri_id, parca_no) * FROM arkon_saha_atamasi
              WHERE $1::int[] IS NULL OR is_emri_id = ANY($1::int[])
              ORDER BY is_emri_id, parca_no, id DESC) s
       JOIN kisi k ON k.id = s.kisi_id
      WHERE s.olay = 'ver'`,
    [isEmriIdleri === undefined ? null : [...isEmriIdleri]],
  );
}

// Son olayı "plana-dön" olan iş: atama kaldırılmıştır, seçimsiz devam son kapanan makinede değil planın yerinde sürer (Risk D2).
export async function sahaPlanaDondu(db: Db, isEmriId: number): Promise<boolean> {
  const r = await db.tek<{ olay: string }>('SELECT olay FROM arkon_saha_atamasi WHERE is_emri_id = $1 AND parca_no = 0 ORDER BY id DESC LIMIT 1', [isEmriId]);
  return r?.olay === 'plana-don';
}

// Son saha olayı olan işler (atama ya da plana dönüş): seçimsiz devam son kapanan makinede sürmez.
export async function sahaOlayliIsler(db: Db, isEmriIdleri: readonly number[]): Promise<Set<number>> {
  if (isEmriIdleri.length === 0) return new Set();
  const satirlar = await db.sorgu<{ id: number }>(
    'SELECT DISTINCT is_emri_id AS id FROM arkon_saha_atamasi WHERE is_emri_id = ANY($1::int[]) AND parca_no = 0', [[...isEmriIdleri]]);
  return new Set(satirlar.map((s) => s.id));
}

// Aynı işin iki ataması sırayla yürür: ikincisi birincinin yazdığını görür.
export async function sahaAtamasiKilitle(db: Db, isEmriId: number): Promise<void> {
  await islemKilidiAl(db, 'arkon_saha_atamasi', isEmriId);
}

export async function sahaAtamasiEkle(
  db: Db, isEmriId: number, parcaNo: number, kisiId: number, g: { tur: 'makine' | 'kisi'; id: number; neden: string; aciklama: string | null } | null,
): Promise<void> {
  await db.sorgu(
    `INSERT INTO arkon_saha_atamasi (is_emri_id, parca_no, olay, kaynak_tur, kaynak_id, neden, aciklama, kisi_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [isEmriId, parcaNo, g === null ? 'plana-don' : 'ver', g?.tur ?? null, g?.id ?? null, g?.neden ?? null, g?.aciklama ?? null, kisiId],
  );
}

// 3494-3 a: iş emrine özel madde emrin hazırlık listesindedir (uretim-emirleri disari.ts); eski tablolar salt okunur kalır.
// Aynı iş emrine eşzamanlı ekleme ve işaretleme sırayla yürür (azami sayı ve son olay denetimi kilit altında).
export async function hazirlikMaddesiKilitle(db: Db, isEmriId: number): Promise<void> {
  await islemKilidiAl(db, 'arkon-hazirlik-maddesi', isEmriId);
}

export async function cihazBagiEkle(db: Db, cihaz: string, istasyonId: number, makineId: number | null, kisiId: number): Promise<void> {
  await db.sorgu('INSERT INTO arkon_cihaz_bagi (cihaz, istasyon_id, makine_id, kisi_id) VALUES ($1, $2, $3, $4)', [cihaz, istasyonId, makineId, kisiId]);
}

// Yalnız istasyona bağlanmış cihaz; aynı beş dakikadaki ikinci haber satıra dokunmaz.
export async function terminalHaberiYaz(db: Db, cihaz: string, an: Date): Promise<void> {
  await db.sorgu(
    `INSERT INTO arkon_terminal_haberi AS h (cihaz, son_gorulme)
     SELECT $1, $2 WHERE EXISTS (SELECT 1 FROM arkon_cihaz_bagi b WHERE b.cihaz = $1)
     ON CONFLICT (cihaz) DO UPDATE SET son_gorulme = EXCLUDED.son_gorulme WHERE h.son_gorulme < EXCLUDED.son_gorulme`, [cihaz, an]);
}
// Cihazın istasyonu son bağıdır.
export function terminalHaberleri(db: Db, enEski: Date): Promise<{ istasyonId: number; sonGorulme: number }[]> {
  return db.sorgu(
    `SELECT b.istasyon_id AS "istasyonId", (extract(epoch FROM h.son_gorulme) * 1000)::float8 AS "sonGorulme"
       FROM arkon_terminal_haberi h
       CROSS JOIN LATERAL (SELECT istasyon_id FROM arkon_cihaz_bagi WHERE cihaz = h.cihaz ORDER BY id DESC LIMIT 1) b
      WHERE h.son_gorulme >= $1`, [enEski]);
}

// 4272: operatör hazırlığı. Tanımlar küçük tablodur; işaretlerin hâli (iş emri, madde) başına son olaydır.
export interface OperatorHazirlikMaddeSatiri {
  id: number; ad: string; aciklama: string | null; simge: string; sira: number; acik: boolean; tur: string | null; surum: number;
}
export function operatorHazirlikMaddeleri(db: Db): Promise<OperatorHazirlikMaddeSatiri[]> {
  return db.sorgu<OperatorHazirlikMaddeSatiri>(
    `SELECT id, ad, aciklama, simge, sira, acik, istasyon_turu AS tur, surum FROM arkon_operator_hazirlik_maddesi
      ORDER BY istasyon_turu NULLS FIRST, sira, id`);
}
export interface OperatorHazirlikOlaySatiri { id: number; isEmriId: number; maddeId: number; olay: 'isaretle' | 'kaldir'; kisiId: number; zaman: string }
export function operatorHazirlikSonOlaylari(db: Db, isEmriIdleri: readonly number[]): Promise<OperatorHazirlikOlaySatiri[]> {
  if (isEmriIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<OperatorHazirlikOlaySatiri>(
    `SELECT DISTINCT ON (is_emri_id, madde_id) id, is_emri_id AS "isEmriId", madde_id AS "maddeId", olay, kisi_id AS "kisiId", ${zamanMetni('zaman')} AS zaman
       FROM arkon_operator_hazirlik_olayi WHERE is_emri_id = ANY($1::int[]) ORDER BY is_emri_id, madde_id, id DESC`, [[...isEmriIdleri]]);
}
// Aynı iş emrine iki cihazın yazması sırayla girer (beklenen son olay kilitten sonra okunur).
export async function operatorHazirlikKilitle(db: Db, isEmriId: number): Promise<void> {
  await islemKilidiAl(db, 'arkon-operator-hazirligi', isEmriId);
}
export async function operatorHazirlikOlayiEkle(db: Db, isEmriId: number, maddeId: number, olay: 'isaretle' | 'kaldir', kisiId: number): Promise<void> {
  await db.sorgu('INSERT INTO arkon_operator_hazirlik_olayi (is_emri_id, madde_id, olay, kisi_id) VALUES ($1, $2, $3, $4)', [isEmriId, maddeId, olay, kisiId]);
}

// 4640 D5: günlük hedef kaydı. Yalnız eklenir (tetikleyici); ikinci yazım ON CONFLICT ile sessizce düşer, ilk değer kalır.

export async function gunlukHedefKilidi(db: Db, tarih: string): Promise<void> {
  await islemKilidiAl(db, `arkon-gunluk-hedef-${tarih}`);
}

export async function gunlukHedefGunuVarMi(db: Db, tarih: string): Promise<boolean> {
  return (await db.tek<{ var: boolean }>('SELECT EXISTS (SELECT 1 FROM arkon_gunluk_hedef_gunu WHERE tarih = $1::date) AS var', [tarih]))?.var ?? false;
}

export async function gunlukHedefGunuYaz(db: Db, tarih: string): Promise<void> {
  await db.sorgu('INSERT INTO arkon_gunluk_hedef_gunu (tarih) VALUES ($1::date) ON CONFLICT DO NOTHING', [tarih]);
}

export async function gunlukHedefleriYaz(db: Db, tarih: string, satirlar: readonly GunlukHedefKaydi[]): Promise<void> {
  if (satirlar.length === 0) return;
  await db.sorgu(
    `INSERT INTO arkon_gunluk_hedef (tarih, kaynak_tur, kaynak_id, is_emri_id, tur, hedef, neden)
     SELECT $1::date, k.kaynak_tur, k.kaynak_id, k.is_emri_id, k.tur, k.hedef, k.neden
       FROM jsonb_to_recordset($2::jsonb) AS k(kaynak_tur text, kaynak_id int, is_emri_id int, tur text, hedef int, neden text)
     ON CONFLICT DO NOTHING`,
    [tarih, JSON.stringify(satirlar.map((s) => ({
      kaynak_tur: s.kaynakTur, kaynak_id: s.kaynakId, is_emri_id: s.isEmriId, tur: s.tur, hedef: s.hedef, neden: s.neden,
    })))],
  );
}

export function gunlukHedefKayitlari(db: Db, tarih: string): Promise<GunlukHedefKaydi[]> {
  return db.sorgu<GunlukHedefKaydi>(
    `SELECT kaynak_tur AS "kaynakTur", kaynak_id AS "kaynakId", is_emri_id AS "isEmriId", tur, hedef, neden
       FROM arkon_gunluk_hedef WHERE tarih = $1::date ORDER BY id`,
    [tarih],
  );
}

// 4712: haftalık rapor. Aralıktaki gün başı görüntüleri tek okumada; görüntüsü alınmış günler ve ilk kayıt günü ayrıca.
export function gunlukHedefAraligi(db: Db, baslangic: string, bitis: string): Promise<(GunlukHedefKaydi & { tarih: string })[]> {
  return db.sorgu<GunlukHedefKaydi & { tarih: string }>(
    `SELECT tarih::text AS tarih, kaynak_tur AS "kaynakTur", kaynak_id AS "kaynakId", is_emri_id AS "isEmriId", tur, hedef, neden
       FROM arkon_gunluk_hedef WHERE tarih BETWEEN $1::date AND $2::date ORDER BY tarih, id`,
    [baslangic, bitis],
  );
}

export async function gunlukHedefGunleri(db: Db, baslangic: string, bitis: string): Promise<{ ilk: string | null; gunler: string[] }> {
  const r = await db.tek<{ ilk: string | null; gunler: string[] | null }>(
    `SELECT min(tarih)::text AS ilk, array_agg(tarih::text ORDER BY tarih) FILTER (WHERE tarih BETWEEN $1::date AND $2::date) AS gunler FROM arkon_gunluk_hedef_gunu`,
    [baslangic, bitis],
  );
  return { ilk: r?.ilk ?? null, gunler: r?.gunler ?? [] };
}
