import type { Db } from '#cekirdek/db.ts';
import { CALISMA_SAHIBI, ISO } from '../ortak/sorgular.ts';

// 4850: SmartES'ten gelen emrin CORE'a devralınması: yönetim alanları, izi ve durdurulan çalışmanın sahibi.
const SON_BASLATMA = (adim: string) => `(SELECT u.id FROM uretim_kaydi u WHERE u.is_emri_id = ${adim} AND u.olay = 'baslat' ORDER BY u.zaman DESC, u.id DESC LIMIT 1)`;
const SAHIP = (adim: string) => `(SELECT ${CALISMA_SAHIBI('k')} FROM uretim_kaydi k WHERE k.id = ${SON_BASLATMA(adim)})`;
const SON_OLAY = (adim: string) => `(SELECT o.olay FROM uretim_olayi o WHERE o.is_emri_id = ${adim} AND o.olay <> 'ayar' ORDER BY o.zaman DESC, o.id DESC LIMIT 1)`;

export type SmartesSayimi = 'durdur' | 'al';
// 'acik': çalışma devralmada durduruldu, sonra kimse yazmadı. null: hiç başlatılmamış ya da kaynağı bilinmeyen eski kayıt.
export type CalismaSahibi = 'terminal' | 'smartes' | 'elle' | 'acik';
export interface AdimYonetimi {
  devralindi: boolean; sayim: SmartesSayimi | null; sinir: Date | null; esitlemeAni: Date | null;
  // Son çalışmanın sahibi (bitmiş olsa da) ve adımın açık olup duraklamış olması; yalnız devralınan emirde sorulur.
  sahip: CalismaSahibi | null; durakladi: boolean;
}
// Adımın emri SmartES'ten geldiyse kimin yönettiği; başka emirde null.
export async function adimYonetimleri(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, AdimYonetimi>> {
  if (isEmriIdleri.length === 0) return new Map();
  const r = await db.sorgu<AdimYonetimi & { id: number }>(
    `SELECT i.id, e.smartes_yonetim IS NOT DISTINCT FROM 'core' AS devralindi, e.smartes_sayimi AS sayim, e.smartes_sayim_siniri AS sinir, e.smartes_esitleme_ani AS "esitlemeAni",
            CASE WHEN e.smartes_yonetim = 'core' THEN ${SAHIP('i.id')} END AS sahip,
            CASE WHEN e.smartes_yonetim = 'core' AND i.durum = 'calisiyor' THEN COALESCE(${SON_OLAY('i.id')} = 'duraklat', false) ELSE false END AS durakladi
       FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id WHERE i.id = ANY($1::int[]) AND e.acilis_kaynagi = 'smartes'`, [isEmriIdleri]);
  return new Map(r.map(({ id, ...y }) => [id, y]));
}
export const adimYonetimi = async (db: Db, isEmriId: number): Promise<AdimYonetimi | null> => (await adimYonetimleri(db, [isEmriId])).get(isEmriId) ?? null;

// Son devrin sahibi bir kez yazılır; devri olmayan çalışmada satır eklenmez.
export async function calismaSahibiYaz(db: Db, g: { isEmriId: number; kaynak: 'terminal' | 'smartes' | 'elle'; kisiId: number }): Promise<void> {
  await db.sorgu(
    `INSERT INTO uretim_emirleri_calisma_devri_sahibi (devir_id, kaynak, kisi_id, zaman)
     SELECT d.id, $2, $3, clock_timestamp() FROM uretim_emirleri_calisma_devri d WHERE d.baslat_kaydi_id = ${SON_BASLATMA('$1::int')} ORDER BY d.id DESC LIMIT 1
     ON CONFLICT (devir_id) DO NOTHING`, [g.isEmriId, g.kaynak, g.kisiId]);
}

export interface DevralmaEmri { id: number; no: string; smartesNo: string | null; malzemeNo: number | null; projeId: number | null; acik: boolean; smartesten: boolean; devralindi: boolean; sayim: SmartesSayimi | null }
export const devralmaEmri = (db: Db, id: number): Promise<DevralmaEmri | null> => db.tek<DevralmaEmri>(
  `SELECT e.id, e.emir_no AS no, e.smartes_no AS "smartesNo", e.malzeme_no AS "malzemeNo", e.proje_id AS "projeId", e.durum IN ('planli', 'basladi') AND NOT e.arsiv AS acik, e.acilis_kaynagi IS NOT DISTINCT FROM 'smartes' AS smartesten,
          e.smartes_yonetim IS NOT DISTINCT FROM 'core' AS devralindi, e.smartes_sayimi AS sayim FROM uretim_emri e WHERE e.id = $1`, [id]);

// smartes: açık çalışmayı SmartES sayıyor; suruyor: duruşta değil.
export interface DevralmaAdimi { id: number; bagli: boolean; smartes: boolean; suruyor: boolean }
export const devralmaAdimlari = (db: Db, emirId: number): Promise<DevralmaAdimi[]> => db.sorgu<DevralmaAdimi>(
  `SELECT i.id, i.smartes_id IS NOT NULL AS bagli, i.durum = 'calisiyor' AND COALESCE(${SAHIP('i.id')} = 'smartes', false) AS smartes,
          i.durum = 'calisiyor' AND COALESCE(${SON_OLAY('i.id')}, 'devam') = 'devam' AS suruyor
     FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = $1 ORDER BY i.sira`, [emirId]);

// Yönetim alanları yalnız bu işaretle değişir (uretim_emri_smartes_kilidi).
export async function yonetimiYaz(db: Db, g: { emirId: number; sayim: SmartesSayimi; sinir: Date | null; esitlemeAni: Date }): Promise<void> {
  await db.sorgu("SELECT set_config('tmiv2.smartes_devri', 'evet', true)");
  await db.sorgu(
    `UPDATE uretim_emri SET smartes_yonetim = 'core', smartes_sayimi = $2, smartes_sayim_siniri = $3, smartes_esitleme_ani = $4, surum = surum + 1 WHERE id = $1`,
    [g.emirId, g.sayim, g.sinir, g.esitlemeAni]);
  await db.sorgu("SELECT set_config('tmiv2.smartes_devri', '', true)");
}

// Yeni alınan emir CORE yönetiminde açılır: SmartES sayımı sürer; adet SmartES'in açılış adedidir, eşitleme anı yoktur.
export async function coreYonetimindeAc(db: Db, emirId: number): Promise<void> {
  await db.sorgu("SELECT set_config('tmiv2.smartes_devri', 'evet', true)");
  await db.sorgu("UPDATE uretim_emri SET smartes_yonetim = 'core', smartes_sayimi = 'al' WHERE id = $1", [emirId]);
  await db.sorgu("SELECT set_config('tmiv2.smartes_devri', '', true)");
}
// Emirlerden, yönetimini ya da SmartES sayımını kişinin değiştirdikleri; CORE yönetiminde açılıp öyle kalan emir bunlardan değildir.
export const kisininYonettikleri = async (db: Db, emirIdleri: readonly number[]): Promise<Set<number>> => new Set((await db.sorgu<{ id: number }>(
  'SELECT DISTINCT uretim_emri_id AS id FROM uretim_emirleri_smartes_yonetim_kaydi WHERE uretim_emri_id = ANY($1::int[])', [[...emirIdleri]])).map((x) => x.id));

export interface YonetimAdimi {
  isEmriId: number; smartesAdet: number | null; coreAdet: number; eklenen: number; kapanan: number; kapananFire: number; durduruldu: boolean; kalmaNedeni: string | null;
}
export interface YonetimKaydi {
  tur: 'devral' | 'sayim'; sayim: SmartesSayimi; adet: 'kalsin' | 'getir' | null; gerekce: string; kisiId: number; kapananSayim: number; kapananHareket: number;
}
export async function yonetimKaydiYaz(db: Db, g: YonetimKaydi & { emirId: number; an: string; adimlar: readonly YonetimAdimi[] }): Promise<number> {
  const { id } = (await db.tek<{ id: number }>(
    `INSERT INTO uretim_emirleri_smartes_yonetim_kaydi (uretim_emri_id, tur, sayim, adet, gerekce, kisi_id, zaman, kapanan_sayim, kapanan_hareket)
     VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz, $8, $9) RETURNING id`,
    [g.emirId, g.tur, g.sayim, g.adet, g.gerekce, g.kisiId, g.an, g.kapananSayim, g.kapananHareket]))!;
  const a = g.adimlar;
  await db.sorgu(
    `INSERT INTO uretim_emirleri_smartes_yonetim_adimi (kayit_id, is_emri_id, smartes_adet, core_adet, eklenen, kapanan, kapanan_fire, durduruldu, kalma_nedeni)
     SELECT $1, x.* FROM unnest($2::int[], $3::int[], $4::int[], $5::int[], $6::int[], $7::int[], $8::boolean[], $9::text[]) AS x`,
    [id, a.map((x) => x.isEmriId), a.map((x) => x.smartesAdet), a.map((x) => x.coreAdet), a.map((x) => x.eklenen), a.map((x) => x.kapanan), a.map((x) => x.kapananFire),
      a.map((x) => x.durduruldu), a.map((x) => x.kalmaNedeni)]);
  return id;
}
export const calismaDevriYaz = (db: Db, g: { kayitId: number; isEmriId: number; an: string }): Promise<unknown> => db.sorgu(
  `INSERT INTO uretim_emirleri_calisma_devri (kayit_id, baslat_kaydi_id, zaman) SELECT $1, b.id, $3::timestamptz FROM (SELECT ${SON_BASLATMA('$2::int')} AS id) b WHERE b.id IS NOT NULL`,
  [g.kayitId, g.isEmriId, g.an]);

export interface YonetimIzi extends YonetimKaydi { zaman: string; adimlar: (YonetimAdimi & { opNo: number })[] }
export async function yonetimIzi(db: Db, emirId: number): Promise<YonetimIzi[]> {
  const kayitlar = await db.sorgu<Omit<YonetimIzi, 'adimlar'> & { id: number }>(
    `SELECT id, tur, sayim, adet, gerekce, kisi_id AS "kisiId", kapanan_sayim AS "kapananSayim", kapanan_hareket AS "kapananHareket", ${ISO('zaman')} AS zaman
       FROM uretim_emirleri_smartes_yonetim_kaydi WHERE uretim_emri_id = $1 ORDER BY id DESC`, [emirId]);
  if (kayitlar.length === 0) return [];
  const adimlar = await db.sorgu<YonetimAdimi & { opNo: number; kayitId: number }>(
    `SELECT a.kayit_id AS "kayitId", a.is_emri_id AS "isEmriId", i.op_no AS "opNo", a.smartes_adet AS "smartesAdet", a.core_adet AS "coreAdet", a.eklenen, a.kapanan,
            a.kapanan_fire AS "kapananFire", a.durduruldu, a.kalma_nedeni AS "kalmaNedeni"
       FROM uretim_emirleri_smartes_yonetim_adimi a JOIN uretim_emirleri_is_emri i ON i.id = a.is_emri_id WHERE a.kayit_id = ANY($1::int[]) ORDER BY i.sira`, [kayitlar.map((k) => k.id)]);
  return kayitlar.map(({ id, ...k }) => ({ ...k, adimlar: adimlar.filter((a) => a.kayitId === id).map(({ kayitId: _, ...a }) => a) }));
}

// Verilen emirlerden devralınmış olanların SmartES sayımı seçimi.
export async function devralinanSayimlari(db: Db, emirIdleri: readonly number[]): Promise<Map<number, SmartesSayimi>> {
  if (emirIdleri.length === 0) return new Map();
  return new Map((await db.sorgu<{ id: number; sayim: SmartesSayimi }>(
    "SELECT id, smartes_sayimi AS sayim FROM uretim_emri WHERE id = ANY($1::int[]) AND smartes_yonetim = 'core'", [[...emirIdleri]])).map((x) => [x.id, x.sayim]));
}

// Devralınmış emirlerin SmartES satırına bağlı adımları. kapanis: adım CORE'da bittiyse 'bitti', emir ya da adım iptalse 'pasif'; başka emre
// katılmış emir listede yoktur. emirIptal: emri kişi kapattı. bolundu: emrin partisi ya da kolu var.
export interface DevralinanSmartesAdimi { emirId: number; isEmriId: number; opNo: number; smartesId: number; adet: number; sayim: SmartesSayimi; bolundu: boolean; emirIptal: boolean; kapanis: 'bitti' | 'pasif' | null }
export const devralinanSmartesAdimlari = (db: Db, emirId: number | null = null): Promise<DevralinanSmartesAdimi[]> => db.sorgu<DevralinanSmartesAdimi>(
  `SELECT e.id AS "emirId", i.id AS "isEmriId", i.op_no AS "opNo", i.smartes_id::float8 AS "smartesId", e.adet, e.smartes_sayimi AS sayim,
          EXISTS (SELECT 1 FROM uretim_emri k WHERE k.ust_emir_id = e.id) AS bolundu, e.durum = 'iptal' AS "emirIptal",
          CASE WHEN i.durum = 'iptal' THEN 'pasif' WHEN i.durum = 'tamam' OR e.durum = 'bitti' THEN 'bitti' WHEN e.durum = 'iptal' THEN 'pasif' END AS kapanis
     FROM uretim_emri e JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = e.id
    WHERE e.smartes_yonetim = 'core' AND i.smartes_id IS NOT NULL AND e.birlestigi_emir_id IS NULL AND ($1::int IS NULL OR e.id = $1) ORDER BY e.id, i.sira`, [emirId]);
