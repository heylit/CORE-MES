import type { Db } from '#cekirdek/db.ts';
import { siralamaSql } from '#cekirdek/liste.ts';
import type { Dilim, SiralamaIstegi, SiralamaTanimi } from '#cekirdek/liste.ts';
import { ACIK_EMIR_DURUMLARI, type BitenEmirlerSorgusu, type EmirDurumu, type EmirKaydi, type KayitOlayi, type SayimTuru } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { malzemeKartiIzParametreleri, type MalzemeKartiAnahtari, type MalzemeKartiIzi } from '#paylasilan/malzeme-karti-izi.ts';
import { HESAP } from '../gecis/sorgular.ts';
import { ARAMA, AYIRMA_SATIRI, CALISMA_SAHIBI, ISO, KAPALI, KARAR_SATIRI, NULLU_ISO, TERMINAL_IS_EMRI } from '../ortak/sorgular.ts';

// Paralel adım (639): yazan komut adımı biliyorsa satır o adıma bağlanır; bilmiyorsa (eski çağrı) terminal iş emrine.
const ADIM_IS_EMRI = (emir: string, adim: string) => `COALESCE(${adim}::int, ${TERMINAL_IS_EMRI(emir)})`;

export interface EmirSatiri {
  id: number;
  emirNo: string;
  parcaNo: string;
  parcaAd: string;
  adet: number;
  // İş emirli emirde sıradaki iş emrinin istasyonudur; kaynak atanmamışsa ya da iş emri fasonsa boştur.
  istasyonId: number | null;
  // Yalnız iş emirli emirde dolu.
  malzemeNo: number | null;
  durum: EmirDurumu;
  acanId: number;
  acilma: string;
  baslama: string | null;
  bitis: string | null;
  iptal: string | null;
  saglamAdet: number | null;
  surum: number;
  rotaBekliyor: boolean;
  // 4282: partilere dağıtılmış ana emir (üst kayıt) üretmez; terminal komutları ve açık emir okumaları onu dışarıda bırakır.
  ustKayit: boolean;
}

export interface KayitSatiri {
  id: number;
  emirId: number;
  kisiId: number;
  istasyonId: number;
  olay: KayitOlayi;
  saglamAdet: number | null;
  adet: number | null;
  durusNedeniId: number | null;
  hurdaNedeniId: number | null;
  // Yalnız kalite kararında dolu olabilir; sütundan önceki karar satırında bilinmez (null).
  kararVerenId: number | null;
  zaman: string;
}

const EMIR = `e.id, e.emir_no AS "emirNo", e.parca_no AS "parcaNo", e.parca_ad AS "parcaAd", e.adet,
  e.istasyon_id AS "istasyonId", e.durum, e.acan_id AS "acanId", ${ISO('e.acilma')} AS acilma,
  ${NULLU_ISO('e.baslama')} AS baslama, ${NULLU_ISO('e.bitis')} AS bitis, ${NULLU_ISO('e.iptal')} AS iptal,
  e.saglam_adet AS "saglamAdet", e.malzeme_no AS "malzemeNo", e.surum, e.rota_bekliyor AS "rotaBekliyor", e.ust_kayit AS "ustKayit"`;

// Verilen emirlerden işi sürebilecek olanlar (bitmemiş, iptal edilmemiş, partilere dağıtılmamış) ve rotasını bekleyip beklemediği.
export const surebilecekEmirler = (db: Db, idler: readonly number[]): Promise<{ id: number; rotaBekliyor: boolean }[]> =>
  idler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT id, rota_bekliyor AS "rotaBekliyor" FROM uretim_emri
      WHERE id = ANY($1::int[]) AND durum IN ('taslak', 'planli', 'basladi') AND NOT ust_kayit`,
    [[...idler]],
  );

// Birleşmiş partilerin hedef emri (kart #262) ve kendi adımlarında sayılan net hurdasıyla reddi; birleşmemiş emir listede yoktur.
export function birlesmeHedefleri(db: Db, emirIdleri: readonly number[]): Promise<{ id: number; adet: number; hedefId: number; hedefNo: string; hurda: number; red: number }[]> {
  return db.sorgu(
    `SELECT e.id, e.adet, h.id AS "hedefId", h.emir_no AS "hedefNo",
            (SELECT COALESCE(sum(s.adet), 0)::int FROM uretim_sayimi s WHERE s.emir_id = e.id AND s.tur = 'hurda') AS hurda,
            (SELECT COALESCE(sum(s.adet), 0)::int FROM uretim_sayimi s WHERE s.emir_id = e.id AND s.tur = 'red') AS red
       FROM uretim_emri e JOIN uretim_emri h ON h.id = e.birlestigi_emir_id WHERE e.id = ANY($1::int[])`,
    [[...emirIdleri]],
  );
}

// Durum verilirse yalnız o durum; verilmezse `hepsi` değilse yalnız açık emirler.
export function emirleriGetir(db: Db, durum: EmirDurumu | null, yalnizIstasyonlu: boolean, hepsi = false): Promise<EmirSatiri[]> {
  return db.sorgu<EmirSatiri>(
    `SELECT ${EMIR} FROM uretim_emri e WHERE ($1::text IS NULL OR e.durum = $1) AND (NOT $2::boolean OR e.istasyon_id IS NOT NULL)
        AND ($1::text IS NOT NULL OR $3::boolean OR NOT ${KAPALI}) ORDER BY e.id DESC`,
    [durum, yalnizIstasyonlu, hepsi],
  );
}

export function emirleriKimlikleGetir(db: Db, idler: readonly number[]): Promise<EmirSatiri[]> {
  return db.sorgu<EmirSatiri>(`SELECT ${EMIR} FROM uretim_emri e WHERE e.id = ANY($1::int[]) ORDER BY e.id DESC`, [[...idler]]);
}

// Açık (planlı ya da başlamış, arşivde olmayan) emirler ve üst işleri. Bütün satır okunmaz: yalnız sayılacaklar içindir.
export const acikEmirUstleri = (db: Db): Promise<{ id: number; ustEmirId: number | null }[]> => db.sorgu(
  `SELECT e.id, e.ust_emir_id AS "ustEmirId" FROM uretim_emri e WHERE e.durum = ANY($1::text[]) AND NOT e.arsiv`, [[...ACIK_EMIR_DURUMLARI]]);

// Son `gun` günde kapanan (biten ya da iptal) emirler, en yeni üstte. Sınır sunucu saatine göredir; kapanış anı
// olmayan kapalı emir gelmez. Fabrika Haritası açık emirleri ayrıca okur; bütün geçmiş her yoklamada taşınmaz (karar 1613 a).
export function yeniKapananEmirleriGetir(db: Db, gun: number, yalnizIstasyonlu: boolean): Promise<EmirSatiri[]> {
  return db.sorgu<EmirSatiri>(
    `SELECT ${EMIR} FROM uretim_emri e WHERE ${KAPALI} AND (NOT $2::boolean OR e.istasyon_id IS NOT NULL)
        AND COALESCE(e.bitis, e.iptal) >= now() - make_interval(days => $1::int) ORDER BY e.id DESC`,
    [gun, yalnizIstasyonlu],
  );
}

export interface BitenSuzgeci {
  durum: EmirDurumu | null;
  ara: string | null;
  // Deneme işaretli emirler sayfalı listede sayılmaz ve gösterilmez (3395 madde 2).
  gizli?: readonly number[] | undefined;
}

const BITEN_IZLEME = `FROM uretim_emri e WHERE ${KAPALI} AND ($1::text IS NULL OR e.durum = $1) AND (NOT $2::boolean OR e.istasyon_id IS NOT NULL) AND ${ARAMA('3')}
  AND NOT (e.id = ANY($4::int[]))`;

export async function bitenEmirSay(db: Db, s: BitenSuzgeci, yalnizIstasyonlu: boolean): Promise<number> {
  return (await db.tek<{ n: number }>(`SELECT count(*)::int AS n ${BITEN_IZLEME}`, [s.durum, yalnizIstasyonlu, s.ara, [...(s.gizli ?? [])]]))?.n ?? 0;
}

type BitenSiralamasi = NonNullable<BitenEmirlerSorgusu['sirala']>;
const BITEN_SIRALAMASI: SiralamaTanimi<BitenSiralamasi> = {
  sutunlar: {
    emirNo: { sql: 'e.emir_no', tur: 'metin' }, parca: { sql: 'e.parca_no', tur: 'metin' }, termin: { sql: 'e.teslim', tur: 'zaman', bosOlabilir: true },
    adet: { sql: 'e.adet', tur: 'sayi' },
    // İptal emirde ekran sağlam adet yazmaz; sıra da onu boş sayar.
    saglam: { sql: "CASE WHEN e.durum = 'bitti' THEN e.saglam_adet END", tur: 'sayi', bosOlabilir: true },
  },
  ikincil: 'e.id', varsayilan: { sutun: 'e.id', yon: 'azalan' },
};
export function bitenEmirleriGetir(db: Db, s: BitenSuzgeci, yalnizIstasyonlu: boolean, sira: SiralamaIstegi<BitenSiralamasi>, d: Dilim): Promise<EmirSatiri[]> {
  return db.sorgu<EmirSatiri>(
    `SELECT ${EMIR} ${BITEN_IZLEME} ORDER BY ${siralamaSql(BITEN_SIRALAMASI, sira)} LIMIT $5 OFFSET $6`, [s.durum, yalnizIstasyonlu, s.ara, [...(s.gizli ?? [])], d.sinir, d.atla],
  );
}

export function emirBul(db: Db, id: number): Promise<EmirSatiri | null> {
  return db.tek<EmirSatiri>(`SELECT ${EMIR} FROM uretim_emri e WHERE e.id = $1`, [id]);
}

// 4531 D3a: SmartES'in yönettiği emir ve bu transaction'da SmartES senkronu yazmıyor (tetikleyicinin işaretiyle aynı). 4607 a: komut bu emrin
// SmartES bağı olmayan adımına ise kilit yoktur (adım CORE'da sayılır; tetikleyici kapısıyla aynı kural).
export async function smartesKilitliMi(db: Db, id: number, isEmriId: number | null = null): Promise<boolean> {
  return (await db.tek<{ kilitli: boolean }>(
    `SELECT uretim_emri_smartes_yonetir_mi(e.acilis_kaynagi, e.smartes_yonetim) AND NOT uretim_emri_smartes_yazari_mi()
       AND NOT EXISTS (SELECT 1 FROM uretim_emirleri_is_emri i WHERE i.id = $2 AND i.uretim_emri_id = e.id AND i.smartes_id IS NULL) AS kilitli
     FROM uretim_emri e WHERE e.id = $1`, [id, isEmriId],
  ))?.kilitli === true;
}

// 4607 a: emrin SmartES satırına bağlı olmayan adımları (CORE'da sayılır); değer adıma geçmiş sayım (taban) yazılmış mı.
export async function bagsizAdimlar(db: Db, emirId: number): Promise<Map<number, boolean>> {
  return new Map((await db.sorgu<{ id: number; gecmis: boolean }>(
    `SELECT a.id, EXISTS (SELECT 1 FROM uretim_sayimi s WHERE s.is_emri_id = a.id AND s.kaynak = 'gecmis') AS gecmis
       FROM uretim_emirleri_is_emri a WHERE a.uretim_emri_id = $1 AND a.smartes_id IS NULL`, [emirId])).map((r) => [r.id, r.gecmis]));
}

// 4760: devreye alınabilecek emirler: açık SmartES emri, partilere dağıtılmamış.
export const devreyeEmirleri = (db: Db, idler: readonly number[] | null): Promise<{ id: number; no: string; smartesNo: string | null; acilma: string; malzemeNo: number | null; adet: number }[]> => db.sorgu(
  `SELECT e.id, e.emir_no AS no, e.smartes_no AS "smartesNo", ${ISO('e.acilma')} AS acilma, e.malzeme_no AS "malzemeNo", e.adet FROM uretim_emri e
    WHERE ($1::int[] IS NULL OR e.id = ANY($1::int[])) AND e.acilis_kaynagi = 'smartes' AND e.durum IN ('planli', 'basladi') AND NOT e.arsiv AND NOT e.ust_kayit
    ORDER BY e.id DESC`, [idler === null ? null : [...idler]]);

// 4531 D3: SmartES satırının CORE adımı (bir satır tek adıma, UNIQUE); bağ yalnız boş adıma, yalnız senkron işaretiyle (tetikleyici).
// 4607 a: CORE'da başlamış ya da sayım almış adım SmartES'e bağlanmaz; bağlansa aynı adet iki kaynaktan sayılırdı (Risk D2a notu 1).
export async function adimaSmartesBagla(db: Db, isEmriId: number, smartesId: number): Promise<boolean> {
  return (await db.sorgu(
    `UPDATE uretim_emirleri_is_emri a SET smartes_id = $2
      WHERE a.id = $1 AND a.smartes_id IS NULL AND a.durum = 'bekliyor'
        AND NOT EXISTS (SELECT 1 FROM uretim_kaydi k WHERE k.is_emri_id = a.id)
        AND NOT EXISTS (SELECT 1 FROM uretim_sayimi s WHERE s.is_emri_id = a.id)
      RETURNING a.id`, [isEmriId, smartesId])).length === 1;
}

export function smartesBagliAdimlar(db: Db, smartesIdleri: readonly number[]): Promise<{ smartesId: number; isEmriId: number; emirId: number }[]> {
  return db.sorgu(
    `SELECT smartes_id::float8 AS "smartesId", id AS "isEmriId", uretim_emri_id AS "emirId"
       FROM uretim_emirleri_is_emri WHERE smartes_id = ANY($1::bigint[])`,
    [smartesIdleri],
  );
}

export async function smartesKaynakliEmirIdleri(db: Db, emirIdleri: readonly number[]): Promise<number[]> {
  return (await db.sorgu<{ id: number }>(
    `WITH RECURSIVE ata AS (
       SELECT id AS emir, id FROM uretim_emri WHERE id = ANY($1::int[])
       UNION ALL SELECT a.emir, u.ust_emir_id FROM ata a JOIN uretim_emri u ON u.id = a.id WHERE u.ust_emir_id IS NOT NULL)
     SELECT DISTINCT a.emir AS id FROM ata a JOIN uretim_emri u ON u.id = a.id WHERE u.acilis_kaynagi = 'smartes'`, [emirIdleri])).map((r) => r.id);
}

// 4850: verilenlerden SmartES'in yönettikleri (CORE'a devralınan SmartES emri bunlardan değildir).
export async function smartesYonetilenEmirIdleri(db: Db, emirIdleri: readonly number[]): Promise<number[]> {
  return (await db.sorgu<{ id: number }>(
    'SELECT id FROM uretim_emri WHERE id = ANY($1::int[]) AND uretim_emri_smartes_yonetir_mi(acilis_kaynagi, smartes_yonetim)', [emirIdleri])).map((r) => r.id);
}

// 4619: SmartES sayfası, "Üretim sayıları" elle iken açık SmartES emri varsa uyarır (adetler kendiliğinden gelmez).
export async function acikSmartesEmriVarMi(db: Db): Promise<boolean> {
  const r = await db.sorgu<{ var: boolean }>(
    "SELECT EXISTS (SELECT 1 FROM uretim_emri WHERE acilis_kaynagi = 'smartes' AND smartes_sayimi IS DISTINCT FROM 'durdur' AND durum IN ('planli', 'basladi')) AS var", []);
  return r[0]?.var === true;
}

/* ---------------- 4677: SmartES emrinin kapanışı ---------------- */

export async function emrinSmartesSatirlari(db: Db, emirId: number): Promise<number[]> {
  return (await db.sorgu<{ id: number }>(
    'SELECT smartes_id::float8 AS id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND smartes_id IS NOT NULL ORDER BY sira', [emirId])).map((r) => r.id);
}

// Emirde üretim izi: sayım ya da hareket kaydı.
export async function uretimIziVarMi(db: Db, emirId: number): Promise<boolean> {
  const r = await db.tek<{ var: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM uretim_sayimi WHERE emir_id = $1) OR EXISTS (SELECT 1 FROM uretim_kaydi WHERE emir_id = $1) AS var`, [emirId]);
  return r?.var === true;
}

// 4850: CORE yönetiminde açılmış ama kimsenin dokunmadığı emir: kişi devralmamış, bağını koparmamış, CORE'da başlatılmamış ve sayılmamış.
const DOKUNULMAMIS = (emir: string) => `(${emir}.smartes_yonetim = 'core' AND ${emir}.acilis_kaynagi = 'smartes'
    AND NOT EXISTS (SELECT 1 FROM uretim_emirleri_smartes_yonetim_kaydi y WHERE y.uretim_emri_id = ${emir}.id)
    AND NOT EXISTS (SELECT 1 FROM uretim_emirleri_smartes_kopma x WHERE x.yeni_emir_id = ${emir}.id)
    AND NOT EXISTS (SELECT 1 FROM uretim_kaydi b WHERE b.emir_id = ${emir}.id AND b.baslatan_kaynak IN ('terminal', 'elle'))
    AND NOT EXISTS (SELECT 1 FROM uretim_sayimi c WHERE c.emir_id = ${emir}.id AND c.kaynak IN ('terminal', 'elle')))`;

// Kapanışı SmartES'ten gelen açık emirlerin adımları (emirId verilirse yalnız o emir): SmartES'in yönettiği emir ve CORE'da açılıp dokunulmamış
// emir. smartesId boşsa adım CORE'da sayılır (4607 a).
export interface AcikSmartesAdimi {
  emirId: number; emirNo: string; surum: number; isEmriId: number; smartesId: number | null; durum: 'bekliyor' | 'calisiyor' | 'tamam' | 'iptal'; sayimVar: boolean;
}
export function acikSmartesAdimlari(db: Db, emirId: number | null = null): Promise<AcikSmartesAdimi[]> {
  return db.sorgu<AcikSmartesAdimi>(
    `SELECT e.id AS "emirId", e.emir_no AS "emirNo", e.surum, i.id AS "isEmriId", i.smartes_id::float8 AS "smartesId", i.durum,
            EXISTS (SELECT 1 FROM uretim_sayimi u WHERE u.is_emri_id = i.id) AS "sayimVar"
       FROM uretim_emri e JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = e.id
      WHERE (uretim_emri_smartes_yonetir_mi(e.acilis_kaynagi, e.smartes_yonetim) OR ${DOKUNULMAMIS('e')}) AND e.durum IN ('taslak', 'planli', 'basladi') AND NOT e.arsiv AND ($1::int IS NULL OR e.id = $1)
      ORDER BY e.id, i.sira`, [emirId]);
}

// Adımın emri SmartES'ten gelmiş ve CORE'da iptal ya da arşivle kapanmış mı: sonradan gelen SmartES kaydı yazılmaz, nedeniyle görünür kalır.
export async function smartesEmriKapandiMi(db: Db, isEmriId: number): Promise<boolean> {
  return (await db.tek<{ id: number }>(
    `SELECT e.id FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id
      WHERE i.id = $1 AND e.acilis_kaynagi = 'smartes' AND e.durum = 'iptal'`, [isEmriId])) !== null;
}

// İşaret transaction'a yereldir (set_config üçüncü argüman true).
// telafi (4770 D4): yalnız telafi yolunun yazdığı tablolar açılır; liste tetikleyicidedir.
export async function smartesYazarIsareti(db: Db, isaret: 'evet' | 'telafi' | null): Promise<void> {
  await db.sorgu("SELECT set_config('tmiv2.smartes_yazar', $1, true)", [isaret ?? '']);
}

// Geçiş yarışlarında ikinci istek kilidi bekler, sonra güncel durumu görür.
// 4531 D3a: yöneten aynı satırdan okunur (SmartES kapısı CORE emrinde ek sorgu yapmaz). smartesDevri (4850): SmartES'ten gelip CORE'a devralınmış.
export interface EmirSahipligi { smartesYonetiyor: boolean; smartesDevri: boolean }
export function emirKilitle(db: Db, id: number): Promise<(EmirSatiri & EmirSahipligi) | null> {
  return db.tek<EmirSatiri & EmirSahipligi>(
    `SELECT ${EMIR}, uretim_emri_smartes_yonetir_mi(e.acilis_kaynagi, e.smartes_yonetim) AS "smartesYonetiyor", e.smartes_yonetim IS NOT DISTINCT FROM 'core' AS "smartesDevri"
       FROM uretim_emri e WHERE e.id = $1 FOR UPDATE`, [id]);
}

export async function emirEkle(db: Db, g: Omit<EmirKaydi, 'projeId'> & { projeId?: number }, acanId: number): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, proje_id)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [g.parcaNo, g.parcaAd, g.adet, g.istasyonId, acanId, g.projeId ?? null],
  );
  if (satir === null) throw new Error('Üretim emri eklenemedi.');
  return satir.id;
}

export function baslamayiYaz(db: Db, id: number, an: string): Promise<unknown> {
  // İş emirli emirde önceki iş emrinden kalan çalışma hâli sıfırlanır: başlayan iş olaysızdır, yani çalışıyordur.
  // Emrin başlaması ilk adımın başlamasıdır: sonraki adımın başlatılması onu ezmez (bulgu 15.2).
  return db.sorgu(
    `UPDATE uretim_emri SET durum = 'basladi', calisma = 'calisiyor', surum = surum + 1,
            baslama = COALESCE((SELECT min(baslama) FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1), $2::timestamptz)
      WHERE id = $1`,
    [id, an],
  );
}

export function bitisiYaz(db: Db, id: number, saglamAdet: number, an: string): Promise<unknown> {
  return db.sorgu(
    // 4274: ters sırayla elle girilen adımda emrin bitişi son biten adımdan önce olmaz (terminalde an zaten en büyüktür).
    `UPDATE uretim_emri SET durum = 'bitti', saglam_adet = $2, surum = surum + 1,
            bitis = GREATEST($3::timestamptz, (SELECT max(bitis) FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1))
      WHERE id = $1`,
    [id, saglamAdet, an],
  );
}

export function iptaliYaz(db: Db, id: number): Promise<unknown> {
  return db.sorgu(`UPDATE uretim_emri SET durum = 'iptal', iptal = now(), surum = surum + 1 WHERE id = $1`, [id]);
}

// Sunucu saati kilitten sonra bir kez alınır: aynı komutun bütün yazıları aynı anı taşır ve defter sırası
// kilidi alma sırasıyla uyuşur (işlem başlangıç saati beklemeden önceki andır).
export async function anAl(db: Db): Promise<string> {
  const satir = await db.tek<{ an: string }>(`SELECT ${ISO('clock_timestamp()')} AS an`);
  if (satir === null) throw new Error('Saat okunamadı.');
  return satir.an;
}

// İlk parça kararı bekleyen adet de sağlam girişidir. Kaynağı boş satır (kalite kararının çevirdiği) kişinin girişi değildir.
export async function elleSayimVar(db: Db, isEmriId: number, tur: 'saglam' | 'hurda', an: Date): Promise<boolean> {
  const r = await db.tek<{ var: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM uretim_sayimi WHERE is_emri_id = $1 AND adet > 0 AND zaman >= $3 AND kaynak IN ('terminal', 'elle', 'gecmis')
        AND tur = ANY(CASE $2 WHEN 'saglam' THEN ARRAY['saglam', 'karar_bekliyor'] ELSE ARRAY['hurda'] END)) AS var`,
    [isEmriId, tur, an]);
  return r?.var ?? false;
}

// 4894: adıma verilen andan sonra CORE'da girilen sağlam adet (düzeltmeleriyle); hiç giriş yoksa null; sıra istenendir. Kaynaklar elleSayimVar ile aynıdır.
export async function elleSaglamToplamlari(db: Db, adimlar: readonly { isEmriId: number; an: Date }[]): Promise<(number | null)[]> {
  if (adimlar.length === 0) return [];
  const r = await db.sorgu<{ adet: number | null }>(
    `SELECT (SELECT sum(s.adet) FROM uretim_sayimi s WHERE s.is_emri_id = x.id AND s.zaman >= x.an
               AND s.kaynak IN ('terminal', 'elle', 'gecmis') AND s.tur IN ('saglam', 'karar_bekliyor'))::int AS adet
       FROM unnest($1::int[], $2::timestamptz[]) WITH ORDINALITY AS x (id, an, sira) ORDER BY x.sira`,
    [adimlar.map((a) => a.isEmriId), adimlar.map((a) => a.an)]);
  return r.map((x) => x.adet);
}

// Emrin bugüne kadarki en geç zaman damgası (kayıt, olay, sayım, makine, katılım, iş emri); çevrimdışı kayıt bundan önceye yazılmaz.
export async function emrinSonAni(db: Db, emirId: number): Promise<string | null> {
  const satir = await db.tek<{ an: string | null }>(
    `SELECT ${NULLU_ISO('GREATEST(e.baslama, e.bitis, k.an, o.an, s.an, m.an, m.bitis, c.an, c.cikis, i.an, i.bitis, h.an, h.bitis)')} AS an
       FROM uretim_emri e,
            LATERAL (SELECT max(zaman) AS an FROM uretim_kaydi WHERE emir_id = e.id) k,
            LATERAL (SELECT max(zaman) AS an FROM uretim_olayi WHERE emir_id = e.id) o,
            LATERAL (SELECT max(zaman) AS an FROM uretim_sayimi WHERE emir_id = e.id) s,
            LATERAL (SELECT max(baslama) AS an, max(bitis) AS bitis FROM uretim_emirleri_makine_kullanimi WHERE emir_id = e.id) m,
            LATERAL (SELECT max(giris) AS an, max(cikis) AS cikis FROM uretim_emirleri_katilim WHERE emir_id = e.id) c,
            LATERAL (SELECT max(baslama) AS an, max(bitis) AS bitis FROM uretim_emirleri_is_emri WHERE uretim_emri_id = e.id) i,
            LATERAL (SELECT max(baslangic) AS an, max(bitis) AS bitis FROM uretim_emirleri_hazirlik_durusu WHERE uretim_emri_id = e.id) h
      WHERE e.id = $1`,
    [emirId],
  );
  return satir?.an ?? null;
}

// 4274: adımın son anı (elle giriş kayıt anı adım düzeyinde denetlenir; emrin öteki adımlarının olayları sayılmaz).
export async function adiminSonAni(db: Db, emirId: number, isEmriId: number): Promise<string | null> {
  const satir = await db.tek<{ an: string | null }>(
    `SELECT ${NULLU_ISO('GREATEST(i.baslama, i.bitis, k.an, o.an, s.an, m.an, m.bitis, c.an, c.cikis, h.an, h.bitis)')} AS an
       FROM uretim_emirleri_is_emri i,
            LATERAL (SELECT max(zaman) AS an FROM uretim_kaydi WHERE emir_id = $1 AND is_emri_id = i.id) k,
            LATERAL (SELECT max(zaman) AS an FROM uretim_olayi WHERE emir_id = $1 AND is_emri_id = i.id) o,
            LATERAL (SELECT max(zaman) AS an FROM uretim_sayimi WHERE emir_id = $1 AND is_emri_id = i.id) s,
            LATERAL (SELECT max(baslama) AS an, max(bitis) AS bitis FROM uretim_emirleri_makine_kullanimi WHERE emir_id = $1 AND is_emri_id = i.id) m,
            LATERAL (SELECT max(giris) AS an, max(cikis) AS cikis FROM uretim_emirleri_katilim WHERE emir_id = $1 AND is_emri_id = i.id) c,
            LATERAL (SELECT max(baslangic) AS an, max(bitis) AS bitis FROM uretim_emirleri_hazirlik_durusu WHERE uretim_emri_id = $1 AND is_emri_id = i.id) h
      WHERE i.id = $2 AND i.uretim_emri_id = $1`,
    [emirId, isEmriId],
  );
  return satir?.an ?? null;
}

// Emrin terminalden başlatma kaydı var mı (hazırlık olayı emir başına bir kez verilir).
export async function baslatmaKaydiVarMi(db: Db, emirId: number): Promise<boolean> {
  return (await db.tek<{ var: boolean }>("SELECT EXISTS (SELECT 1 FROM uretim_kaydi WHERE emir_id = $1 AND olay = 'baslat') AS var", [emirId]))!.var;
}

export function kayitEkle(
  db: Db, emirId: number, kisiId: number, istasyonId: number, olay: 'baslat' | 'bitir', saglamAdet: number | null,
  an: string, isEmriId: number | null = null, baslatanKaynak: 'terminal' | 'smartes' | 'elle' | null = null,
): Promise<unknown> {
  return db.sorgu(
    `INSERT INTO uretim_kaydi (emir_id, kisi_id, istasyon_id, olay, saglam_adet, zaman, is_emri_id, baslatan_kaynak)
     VALUES ($1, $2, $3, $4, $5, $6::timestamptz, ${ADIM_IS_EMRI('$1', '$7')}, $8)`,
    [emirId, kisiId, istasyonId, olay, saglamAdet, an, isEmriId, baslatanKaynak],
  );
}

// 4248 K2: adımın süren çalışmasının sahibi (4850: devralmada durdurulan SmartES çalışmasının sahibi, sonra ilk yazan kanaldır): son başlatmadan sonra (geri alınmamış) bitiş yoksa o başlatmanın kaynağı. Eski başlatmada boş.
// 4851 D7: adımların emrinde biten adım, sayım ya da kalite kararı eklendikçe değişen iz; aynı kaldıkça emir üretimde değişmemiştir.
export async function emirUretimIzleri(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, string>> {
  if (isEmriIdleri.length === 0) return new Map();
  const r = await db.sorgu<{ id: number; iz: string }>(
    `SELECT i.id, concat_ws(':', (SELECT max(k.id) FILTER (WHERE k.olay = 'bitir') FROM uretim_kaydi k WHERE k.is_emri_id = ANY (e.adimlar)),
                             (SELECT concat(max(s.id), '/', count(s.karar_zamani)) FROM uretim_sayimi s WHERE s.is_emri_id = ANY (e.adimlar))) AS iz
       FROM uretim_emirleri_is_emri i
       JOIN LATERAL (SELECT array_agg(x.id) AS adimlar FROM uretim_emirleri_is_emri x WHERE x.uretim_emri_id = i.uretim_emri_id) e ON true
      WHERE i.id = ANY ($1::int[])`,
    [[...new Set(isEmriIdleri)]],
  );
  return new Map(r.map((x) => [x.id, x.iz]));
}

export type CalismaSahibi = 'terminal' | 'smartes' | 'elle';
export async function adimCalismaSahipleri(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, CalismaSahibi | null>> {
  if (isEmriIdleri.length === 0) return new Map();
  const r = await db.sorgu<{ id: number; kaynak: CalismaSahibi | null }>(
    `SELECT DISTINCT ON (k.is_emri_id) k.is_emri_id AS id, NULLIF(${CALISMA_SAHIBI('k')}, 'acik') AS kaynak FROM uretim_kaydi k
      WHERE k.is_emri_id = ANY($1::int[]) AND k.olay = 'baslat'
        AND NOT EXISTS (SELECT 1 FROM uretim_kaydi b WHERE b.is_emri_id = k.is_emri_id AND b.olay = 'bitir' AND (b.zaman, b.id) > (k.zaman, k.id)
                          AND NOT EXISTS (SELECT 1 FROM uretim_emirleri_bitis_geri_alma g WHERE g.bitir_kaydi_id = b.id))
      ORDER BY k.is_emri_id, k.zaman DESC, k.id DESC`,
    [isEmriIdleri],
  );
  return new Map(r.map((x) => [x.id, x.kaynak]));
}
export const adimCalismaSahibi = async (db: Db, isEmriId: number): Promise<CalismaSahibi | null> => (await adimCalismaSahipleri(db, [isEmriId])).get(isEmriId) ?? null;

export interface SayimYazisi {
  emirId: number;
  kisiId: number;
  istasyonId: number;
  tur: SayimTuru;
  adet: number;
  hurdaNedeniId: number | null;
  duzeltme: boolean;
  an: string;
  refakatPartisiId: number | null;
  // Verilmezse terminal iş emri (paralel adımdan önceki çağrılar).
  isEmriId?: number | null;
  // 2009 b: sayımın makinesi; verilmezse null (makinesiz iş ya da makinesi seçilemeyen sayım).
  makineId?: number | null;
  // 3173: SmartES kaynaklı sayım, SmartES onay kaydının kimliğiyle; verilirse kaynak 'smartes'tir ve aşağıdaki kanal yok sayılır.
  kaynakKimligi?: number | null;
  // 4219 D3: SmartES dışı sayımın geldiği yol; verilmezse kaynak boş kalır (yolu bilinmeyen çağrı uydurulmaz).
  kaynak?: 'terminal' | 'elle' | 'telafi' | null;
  // Sınır dışı ölçümü açık adımda sayılan parçanın ayırması; tür karar_bekliyor'dur.
  ayirmaId?: number | null;
}

// Satırın bağlandığı iş emri döner (sağlam sayım stoka bu iş emriyle yansır); iş emirsiz eski emirde null.
export async function sayimEkle(db: Db, y: SayimYazisi): Promise<{ isEmriId: number | null }> {
  const satir = await db.tek<{ isEmriId: number | null }>(
    `INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, hurda_nedeni_id, duzeltme, zaman, is_emri_id, refakat_partisi_id, makine_id, kaynak, kaynak_kimligi, ayirma_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, ${ADIM_IS_EMRI('$1', '$10')}, $9, $11, CASE WHEN $12::bigint IS NULL THEN $13::text ELSE 'smartes' END, $12, $14)
     RETURNING is_emri_id AS "isEmriId"`,
    [y.emirId, y.kisiId, y.istasyonId, y.tur, y.adet, y.hurdaNedeniId, y.duzeltme, y.an, y.refakatPartisiId, y.isEmriId ?? null, y.makineId ?? null, y.kaynakKimligi ?? null, y.kaynak ?? null, y.ayirmaId ?? null],
  );
  return { isEmriId: satir?.isEmriId ?? null };
}

// 4620 D5c: adımın sayımlarında geçen refakat kartları (hatalı parçanın lotu kartsız girilince aranır; tek açık lot kartı varsa o).
export const adimSayimKartlari = async (db: Db, isEmriId: number): Promise<number[]> =>
  (await db.sorgu<{ id: number }>('SELECT DISTINCT refakat_partisi_id AS id FROM uretim_sayimi WHERE is_emri_id = $1 AND refakat_partisi_id IS NOT NULL ORDER BY 1', [isEmriId])).map((r) => r.id);

// 327 a: emirde hiç sağlam satırı yoksa ilk parça onaylanmamıştır; ret sonrası sayılan da yeniden karar bekler (136 a).
// 744 a: iş emri verilince bakılan o adımın sağlamıdır (ilk parça adım başınadır); verilmezse emrin.
export async function ilkParcaOnaysiz(db: Db, emirId: number, isEmriId: number | null = null): Promise<boolean> {
  const satir = await db.tek<{ yok: boolean }>(
    `SELECT NOT EXISTS (SELECT 1 FROM uretim_sayimi WHERE emir_id = $1 AND tur = 'saglam' AND ($2::int IS NULL OR is_emri_id = $2)) AS yok`, [emirId, isEmriId],
  );
  return satir?.yok ?? false;
}

// İşin verilmiş kararları, sırayla: anı (mikrosaniye), reddettiği ve onayladığı adet. bitti: işte bekleyen bırakmamış.
export interface KararAni { zaman: string; ret: number; onay: number; bitti: boolean }
export const kararAnlari = (db: Db, emirId: number): Promise<KararAni[]> => db.sorgu<KararAni>(
  `SELECT (extract(epoch FROM s.karar_zamani) * 1000000)::bigint::text AS zaman, COALESCE(sum(s.adet) FILTER (WHERE s.tur = 'red'), 0)::int AS ret,
          COALESCE(sum(s.adet) FILTER (WHERE s.tur = 'saglam'), 0)::int AS onay, (array_agg(s.bekleyen ORDER BY s.id DESC))[1] = 0 AS bitti
     FROM (SELECT id, tur, adet, karar_zamani, sum(CASE WHEN tur = 'karar_bekliyor' THEN adet ELSE 0 END) OVER (ORDER BY id) AS bekleyen FROM uretim_sayimi WHERE emir_id = $1) s
    WHERE s.karar_zamani IS NOT NULL GROUP BY s.karar_zamani ORDER BY s.karar_zamani`, [emirId]);

// Karar bekleyen adet iş emri, istasyon, refakat partisi ve makine başına: sayım o anki terminal iş emrine yazılmıştır, sonuç satırı da aynı iş
// emrine, aynı partiye ve aynı makineye gider (2009 b: reddedilen parça makine payında sayılmasın).
export interface KararGrubu { isEmriId: number | null; istasyonId: number; kisiId: number; refakatPartisiId: number | null; makineId: number | null }
export interface KararBekleyenSatir extends KararGrubu { zaman: string; adet: number }

// 5682: karar bekleyeni olan adımın sayımı, makine ve kişi başına. sonra: adımın karar bekleyen ilk satırından başlayarak yeni sayılan adet
// (bekleyen dahil; karar, nakil ve ayırma satırı yeni parça değildir). Hatalı kaydının geç yazılanı fazla sayılabilir: sonra eksik değil fazla çıkar.
export interface BekleyenOncesiSatiri { isEmriId: number; makineId: number | null; kisiId: number; bekleyen: number; toplam: number; sonra: number }
export function bekleyenOncesiGetir(db: Db, isEmriIdleri: readonly number[]): Promise<BekleyenOncesiSatiri[]> {
  return db.sorgu(
    `WITH s AS (
       SELECT id, is_emri_id, zaman, istasyon_id, kisi_id, refakat_partisi_id, makine_id,
              sum(adet) OVER (PARTITION BY is_emri_id, istasyon_id, kisi_id, refakat_partisi_id, makine_id ORDER BY id) AS kumulatif
         FROM uretim_sayimi WHERE is_emri_id = ANY($1::int[]) AND tur = 'karar_bekliyor' AND ayirma_id IS NULL),
     k AS (
       SELECT id, is_emri_id, zaman, kumulatif, COALESCE(max(id) FILTER (WHERE kumulatif = 0) OVER (PARTITION BY is_emri_id, istasyon_id, kisi_id, refakat_partisi_id, makine_id), 0) AS sifir FROM s),
     ilk AS (SELECT is_emri_id, min(id) AS id, min(zaman) AS zaman FROM k WHERE id > sifir GROUP BY is_emri_id),
     satir AS (
       SELECT u.is_emri_id, u.makine_id, u.kisi_id, u.adet, CASE WHEN u.tur = 'karar_bekliyor' AND u.ayirma_id IS NULL THEN u.adet ELSE 0 END AS bekleyen,
              CASE WHEN (u.id >= ilk.id OR u.zaman >= ilk.zaman) AND u.adet > 0 AND u.karar_veren_kisi_id IS NULL AND (u.ayirma_id IS NULL OR NOT u.duzeltme) THEN u.adet ELSE 0 END AS sonra
         FROM uretim_sayimi u JOIN ilk ON ilk.is_emri_id = u.is_emri_id
       UNION ALL
       SELECT h.is_emri_id, h.makine_id, h.kisi_id, h.adet, 0, CASE WHEN h.zaman >= ilk.zaman THEN h.adet ELSE 0 END
         FROM uretim_emirleri_hatali_kaydi h JOIN ilk ON ilk.is_emri_id = h.is_emri_id WHERE h.iptal_zamani IS NULL)
     SELECT is_emri_id AS "isEmriId", makine_id AS "makineId", kisi_id AS "kisiId", sum(bekleyen)::int AS bekleyen, sum(adet)::int AS toplam, sum(sonra)::int AS sonra
       FROM satir GROUP BY is_emri_id, makine_id, kisi_id ORDER BY is_emri_id, makine_id, kisi_id`, [[...new Set(isEmriIdleri)]]);
}

// Sınır dışı ölçümle ayrılmış parça gelmez: ilk parça ve periyodik karar yalnız kendi bekleyenini kapatır.
// Grubun henüz karara bağlanmamış satırları, yazılış sırasıyla: her karar grubu sıfırlar, bu yüzden bekleyen, grubun kümülatif
// toplamının son sıfır olduğu satırdan sonrakilerdir (düzeltmeler dahil). Toplamı sıfır olan grup gelmez. İş emri verilince yalnız o
// adımın satırları gelir (744 a: ilk parça kararı adım başınadır).
export function kararBekleyenSatirlari(db: Db, emirId: number, isEmriId: number | null = null): Promise<KararBekleyenSatir[]> {
  return db.sorgu<KararBekleyenSatir>(
    `WITH s AS (
       SELECT id, is_emri_id, istasyon_id, kisi_id, refakat_partisi_id, makine_id, zaman, adet,
              sum(adet) OVER (PARTITION BY is_emri_id, istasyon_id, kisi_id, refakat_partisi_id, makine_id ORDER BY id) AS kumulatif
         FROM uretim_sayimi WHERE emir_id = $1 AND tur = 'karar_bekliyor' AND ayirma_id IS NULL AND ($2::int IS NULL OR is_emri_id = $2)),
     g AS (
       SELECT is_emri_id, istasyon_id, kisi_id, refakat_partisi_id, makine_id, COALESCE(max(id) FILTER (WHERE kumulatif = 0), 0) AS sifir
         FROM s GROUP BY is_emri_id, istasyon_id, kisi_id, refakat_partisi_id, makine_id)
     SELECT s.is_emri_id AS "isEmriId", s.istasyon_id AS "istasyonId", s.kisi_id AS "kisiId", s.refakat_partisi_id AS "refakatPartisiId",
            s.makine_id AS "makineId", ${ISO('s.zaman')} AS zaman, s.adet
       FROM s JOIN g ON g.is_emri_id IS NOT DISTINCT FROM s.is_emri_id AND g.istasyon_id = s.istasyon_id AND g.kisi_id = s.kisi_id
                    AND g.refakat_partisi_id IS NOT DISTINCT FROM s.refakat_partisi_id AND g.makine_id IS NOT DISTINCT FROM s.makine_id
      WHERE s.id > g.sifir
      ORDER BY s.id`,
    [emirId, isEmriId],
  );
}

// Kararın iki satırı aynı iş emrine ve sayan kişiye yazılır (terminal ya da kararı veren değil): üretim sayanın kalır (348 a).
// Sayım kişisi operatörde kalır (348 a); kararı veren ayrı sütunda, defter onu gösterir (504 a). Satırlar parçanın üretildiği ana,
// kararın anı karar_zamani'na yazılır (645 a).
export function kararSatirlariEkle(
  db: Db, emirId: number, g: KararGrubu, tur: 'saglam' | 'red', uretimAni: string, adet: number, kararAni: string, kararVerenId: number,
  ayirmaId: number | null = null,
): Promise<unknown> {
  return db.sorgu(
    `INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, duzeltme, zaman, is_emri_id, refakat_partisi_id, karar_veren_kisi_id, karar_zamani, makine_id, ayirma_id)
     VALUES ($1, $2, $3, 'karar_bekliyor', -$6::int, true, $5::timestamptz, $4, $8, $9, $10::timestamptz, $11, $12),
            ($1, $2, $3, $7, $6, true, $5::timestamptz, $4, $8, $9, $10::timestamptz, $11, $12)`,
    [emirId, g.kisiId, g.istasyonId, g.isEmriId, uretimAni, adet, tur, g.refakatPartisiId, kararVerenId, kararAni, g.makineId, ayirmaId],
  );
}

// Onay bitmiş iş emrinin ve terminal iş emri olan bitmiş emrin kapanış adedine eklenir: kapanış değeri sayaç toplamıyla tutarlı kalır.
export async function bitmisSaglamaEkle(db: Db, emirId: number, isEmriId: number | null, adet: number): Promise<void> {
  if (isEmriId !== null) {
    await db.sorgu(
      `UPDATE uretim_emirleri_is_emri SET saglam_adet = saglam_adet + $2, surum = surum + 1 WHERE id = $1 AND durum = 'tamam'`, [isEmriId, adet],
    );
  }
  await db.sorgu(
    `UPDATE uretim_emri SET saglam_adet = saglam_adet + $3, surum = surum + 1
      WHERE id = $1 AND durum = 'bitti' AND $2::int IS NOT DISTINCT FROM ${TERMINAL_IS_EMRI('$1')}`,
    [emirId, isEmriId, adet],
  );
}

// Emrin ya da katıldığı emrin kapanışı: ikisinde de sayım ve karar değişmez (1080 a).
const KAPANMIS = (id: string) => `EXISTS (WITH RECURSIVE z(id) AS (SELECT ${id} UNION SELECT x.birlestigi_emir_id FROM z JOIN uretim_emri x ON x.id = z.id WHERE x.birlestigi_emir_id IS NOT NULL)
            SELECT 1 FROM z JOIN uretim_emirleri_kapanis k ON k.uretim_emri_id = z.id AND k.durum = 'tamam')`;
export const kapanmisMi = async (db: Db, emirId: number): Promise<boolean> => (await db.tek<{ kapanmis: boolean }>(`SELECT ${KAPANMIS('$1::int')} AS kapanmis`, [emirId]))!.kapanmis;
// 4471 D3: Uyarır'la son adımı biten emrin karar bekleyeni Kalite Merkezi'nde kalır; bitmiş emirlerden yalnız bekleyeni olanlar. 5383: arşive alınan
// emrin, 5386: başka emre katılmış kolun bekleyeni de öyledir, kapanış tamamlanana kadar kararı verilebilir.
export function kararBekleyenBitmisEmirleriGetir(db: Db): Promise<EmirSatiri[]> {
  return db.sorgu<EmirSatiri>(
    `SELECT ${EMIR} FROM uretim_emri e WHERE (e.durum = 'bitti' OR (e.durum = 'iptal' AND NOT ${KAPANMIS('e.id')})) AND (e.istasyon_id IS NOT NULL OR e.birlestigi_emir_id IS NOT NULL)
        AND (SELECT COALESCE(sum(s.adet), 0) FROM uretim_sayimi s WHERE s.emir_id = e.id AND s.tur = 'karar_bekliyor') > 0
      ORDER BY e.id DESC`,
  );
}

// 5383: emirlerin ve hesabı onlarla birlikte yürüyenlerin (kok: hesabın kökü, 5386) adım başına karar bekleyen (ayrilan: ölçümle ayrılmış bölümü) ve
// kararla reddedilmiş adedi. Hatalı parça kurulunun reddi bekleyenden düşmez, sayılmaz. verilebilir: karar yazılabilir; iki onayla kapanmış ya da başka
// emre katılmadan istasyonu boşalmış emirde yazılamaz. retler: ret kararları, anı mikrosaniye.
export interface BekleyenKararSatiri { kok: number; uretimEmriId: number; isEmriId: number | null; verilebilir: boolean; bekleyen: number; ayrilan: number; ret: number; retler: { adet: number; an: string }[] }
export const bekleyenKararlariGetir = (db: Db, emirIdleri: readonly number[]): Promise<BekleyenKararSatiri[]> => db.sorgu(
  `WITH RECURSIVE ${HESAP('$1')}
   SELECT h.kok, e.id AS "uretimEmriId", s.is_emri_id AS "isEmriId", (e.istasyon_id IS NOT NULL OR e.birlestigi_emir_id IS NOT NULL) AND NOT ${KAPANMIS('e.id')} AS verilebilir,
          COALESCE(sum(s.adet) FILTER (WHERE s.tur = 'karar_bekliyor'), 0)::int AS bekleyen,
          COALESCE(sum(s.adet) FILTER (WHERE s.tur = 'karar_bekliyor' AND s.ayirma_id IS NOT NULL), 0)::int AS ayrilan,
          COALESCE(sum(s.adet) FILTER (WHERE s.tur = 'red'), 0)::int AS ret,
          COALESCE(jsonb_agg(jsonb_build_object('adet', s.adet, 'an', (extract(epoch FROM COALESCE(s.karar_zamani, s.zaman)) * 1000000)::bigint::text)) FILTER (WHERE s.tur = 'red'), '[]') AS retler
     FROM hesap h JOIN uretim_emri e ON e.id = h.id JOIN uretim_sayimi s ON s.emir_id = e.id AND (s.tur = 'karar_bekliyor' OR (s.tur = 'red' AND s.duzeltme))
    GROUP BY h.kok, e.id, s.is_emri_id ORDER BY h.kok, e.id, s.is_emri_id NULLS FIRST`, [[...emirIdleri]]);

// Katılmış kolun istasyonu boştur; kararı verilirken son saydığı istasyon gösterilir.
export const sonSayanIstasyon = async (db: Db, emirId: number): Promise<number | null> =>
  (await db.tek<{ id: number }>('SELECT istasyon_id AS id FROM uretim_sayimi WHERE emir_id = $1 ORDER BY id DESC LIMIT 1', [emirId]))?.id ?? null;

// Emir düzeyinde (bütün iş emirleri): ilk parça kararı emrin bütün parçasına uygulanır. 5386: emre katılmış kolların sayımı da emrindir.
export function kararSayaclariGetir(db: Db, emirIdleri: readonly number[]): Promise<{ emirId: number; kararBekliyor: number; red: number }[]> {
  return db.sorgu<{ emirId: number; kararBekliyor: number; red: number }>(
    `WITH RECURSIVE birim(emir, id) AS (
       SELECT x.id, x.id FROM unnest($1::int[]) x(id)
       UNION
       SELECT b.emir, k.id FROM birim b JOIN uretim_emri k ON k.birlestigi_emir_id = b.id)
     SELECT b.emir AS "emirId", COALESCE(sum(s.adet) FILTER (WHERE s.tur = 'karar_bekliyor'), 0)::int AS "kararBekliyor",
            COALESCE(sum(s.adet) FILTER (WHERE s.tur = 'red'), 0)::int AS red
       FROM birim b JOIN uretim_sayimi s ON s.emir_id = b.id AND s.tur IN ('karar_bekliyor', 'red') GROUP BY b.emir`,
    [[...emirIdleri]],
  );
}

// 744 a: karar bekleyen ve redde kalan adet iş emri (adım) başına; iş emirsiz eski satırda iş emri ve OP boştur.
export function adimKararSayaclariGetir(
  db: Db, emirIdleri: readonly number[],
): Promise<{ emirId: number; isEmriId: number | null; opNo: number | null; kararBekliyor: number; ayrilan: number; red: number }[]> {
  return db.sorgu(
    `SELECT s.emir_id AS "emirId", s.is_emri_id AS "isEmriId", i.op_no AS "opNo",
            COALESCE(sum(s.adet) FILTER (WHERE s.tur = 'karar_bekliyor'), 0)::int AS "kararBekliyor",
            COALESCE(sum(s.adet) FILTER (WHERE s.tur = 'karar_bekliyor' AND s.ayirma_id IS NOT NULL), 0)::int AS ayrilan,
            COALESCE(sum(s.adet) FILTER (WHERE s.tur = 'red'), 0)::int AS red
       FROM uretim_sayimi s LEFT JOIN uretim_emirleri_is_emri i ON i.id = s.is_emri_id
      WHERE s.emir_id = ANY($1::int[]) AND s.tur IN ('karar_bekliyor', 'red')
      GROUP BY s.emir_id, s.is_emri_id, i.op_no ORDER BY s.emir_id, i.op_no NULLS FIRST`,
    [[...emirIdleri]],
  );
}

export function olayEkle(
  db: Db, emirId: number, kisiId: number, istasyonId: number, olay: 'duraklat' | 'durdur' | 'devam' | 'ayar',
  durusNedeniId: number | null, an: string, isEmriId: number | null = null,
): Promise<number> {
  return db.tek<{ id: number }>(
    `INSERT INTO uretim_olayi (emir_id, kisi_id, istasyon_id, olay, durus_nedeni_id, zaman, is_emri_id)
     VALUES ($1, $2, $3, $4, $5, $6::timestamptz, ${ADIM_IS_EMRI('$1', '$7')}) RETURNING id`,
    [emirId, kisiId, istasyonId, olay, durusNedeniId, an, isEmriId],
  ).then((r) => r!.id);
}

// 3760 karar 8 a: olay değişmez; düzeltme ayrı satırdır, raporlar uretim_olayi_gecerli görünümünden okur. Yalnız duruş olayı düzeltilir.
export async function olayDuzeltmesiEkle(
  db: Db, olayId: number, d: { durusNedeniId: number | null; kisiId: number | null; gerekce: string; yazanKisiId: number },
): Promise<boolean> {
  const r = await db.sorgu(
    `INSERT INTO uretim_olayi_duzeltmesi (olay_id, durus_nedeni_id, kisi_id, gerekce, yazan_kisi_id)
     SELECT o.id, $2, $3, $4, $5 FROM uretim_olayi o WHERE o.id = $1 AND ($2::int IS NULL OR o.olay = 'durdur') RETURNING 1`,
    [olayId, d.durusNedeniId, d.kisiId, d.gerekce, d.yazanKisiId],
  );
  return r.length > 0;
}

export interface SayacSatiri {
  emirId: number;
  saglam: number;
  hurda: number;
  kararBekliyor: number;
  red: number;
}

export interface OlaySatiri {
  emirId: number;
  olay: 'duraklat' | 'durdur' | 'devam';
  durusNedeniId: number | null;
  zaman: string;
}

export function sayaclariGetir(db: Db, emirIdleri: readonly number[]): Promise<SayacSatiri[]> {
  return db.sorgu<SayacSatiri>(
    `SELECT emir_id AS "emirId",
            COALESCE(sum(adet) FILTER (WHERE tur = 'saglam'), 0)::int AS saglam,
            COALESCE(sum(adet) FILTER (WHERE tur = 'hurda'), 0)::int AS hurda,
            COALESCE(sum(adet) FILTER (WHERE tur = 'karar_bekliyor'), 0)::int AS "kararBekliyor",
            COALESCE(sum(adet) FILTER (WHERE tur = 'red'), 0)::int AS red
       FROM uretim_sayimi s WHERE emir_id = ANY($1::int[]) AND is_emri_id IS NOT DISTINCT FROM ${TERMINAL_IS_EMRI('s.emir_id')}
      GROUP BY emir_id`,
    [[...emirIdleri]],
  );
}

// İş emri başına işlenen net adet (sağlam, hurda, karar bekleyen, red; düzeltme dahil) ve son sayım anı: karar satırları karar bekleyenden
// düşüp sağlam ya da redde yazıldığı için toplam değişmez. Liste boşken de koşar: plan okumasının sorgu sayısı sabit kalır.
export async function islenenAdetleriGetir(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, { adet: number; kayip: number; sonAn: string }>> {
  const satirlar = await db.sorgu<{ id: number; adet: number; kayip: number; sonAn: Date }>(
    `SELECT is_emri_id AS id, COALESCE(sum(adet), 0)::int AS adet, COALESCE(sum(adet) FILTER (WHERE tur IN ('hurda', 'red')), 0)::int AS kayip, max(zaman) AS "sonAn" FROM uretim_sayimi
      WHERE is_emri_id = ANY($1::int[]) AND tur IN ('saglam', 'hurda', 'karar_bekliyor', 'red') GROUP BY is_emri_id`,
    [[...isEmriIdleri]],
  );
  return new Map(satirlar.map((r) => [r.id, { adet: r.adet, kayip: r.kayip, sonAn: new Date(r.sonAn).toISOString() }]));
}

// 3649: iş emri başına kurulumun yeniden başladığı olaylar: durdur, devam ve makine devri. Duraklatma sırasında (sonraki devama kadar) aynı makineyi
// başka iş kullandıysa duraklatma 'devir' olarak gelir; öteki duraklatmalar kısa mola sayılır, gelmez. Sıra zaman, eşitse olay kimliğidir:
// aynı anda yazılanlar kayıt sırasıyla gelir, kural bu sırayı korur. Liste boşken de koşar.
export type KurulumOlaySatiri = { olay: 'durdur' | 'devir' | 'devam'; zaman: string };
export async function kurulumOlaylariGetir(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, KurulumOlaySatiri[]>> {
  const satirlar = await db.sorgu<{ id: number; olay: KurulumOlaySatiri['olay']; zaman: Date }>(
    `SELECT o.is_emri_id AS id, CASE WHEN o.olay = 'duraklat' THEN 'devir' ELSE o.olay END AS olay, o.zaman
       FROM uretim_olayi o
      WHERE o.is_emri_id = ANY($1::int[])
        AND (o.olay IN ('durdur', 'devam') OR (o.olay = 'duraklat' AND EXISTS (
          SELECT 1 FROM uretim_emirleri_makine_kullanimi k
            JOIN uretim_emirleri_makine_kullanimi d ON d.makine_id = k.makine_id AND d.baslama >= k.bitis
                 AND (d.emir_id, d.is_emri_id) IS DISTINCT FROM (k.emir_id, k.is_emri_id)
           WHERE k.is_emri_id = o.is_emri_id AND k.makine_id IS NOT NULL AND abs(extract(epoch FROM (k.bitis - o.zaman))) < 1
             AND d.baslama < COALESCE((SELECT min(n.zaman) FROM uretim_olayi n WHERE n.is_emri_id = o.is_emri_id AND n.olay = 'devam' AND n.zaman >= o.zaman), 'infinity'::timestamptz))))
      ORDER BY o.zaman, o.id`,
    [[...isEmriIdleri]],
  );
  const h = new Map<number, KurulumOlaySatiri[]>();
  for (const r of satirlar) h.set(r.id, [...(h.get(r.id) ?? []), { olay: r.olay, zaman: new Date(r.zaman).toISOString() }]);
  return h;
}

// Emrin bütün iş emirlerindeki net hurda (düzeltme dahil); sağlamdan farklı olarak her adımın kaybı emrin kaybıdır.
export function hurdaToplamlariGetir(db: Db, emirIdleri: readonly number[]): Promise<{ emirId: number; hurda: number }[]> {
  return db.sorgu<{ emirId: number; hurda: number }>(
    `SELECT emir_id AS "emirId", COALESCE(sum(adet), 0)::int AS hurda
       FROM uretim_sayimi WHERE emir_id = ANY($1::int[]) AND tur = 'hurda' GROUP BY emir_id`,
    [[...emirIdleri]],
  );
}

// Kartlı emirlerin net hurdası (335): kartsız emir satır vermez, hurdasız kartlı emir 0 verir.
export function kartliEmirHurdalari(db: Db, emirIdleri: readonly number[]): Promise<{ uretimEmriId: number; malzemeNo: number; hurda: number }[]> {
  return db.sorgu<{ uretimEmriId: number; malzemeNo: number; hurda: number }>(
    `SELECT e.id AS "uretimEmriId", e.malzeme_no AS "malzemeNo", COALESCE(sum(s.adet) FILTER (WHERE s.tur = 'hurda'), 0)::int AS hurda
       FROM uretim_emri e LEFT JOIN uretim_sayimi s ON s.emir_id = e.id
      WHERE e.id = ANY($1::int[]) AND e.malzeme_no IS NOT NULL GROUP BY e.id ORDER BY e.id`,
    [[...emirIdleri]],
  );
}

// Hurda düzeltmesi son hurdanın nedeniyle yazılır (kart #1194): terminal düzeltmede neden sormaz.
export async function sonHurdaNedeni(db: Db, emirId: number, isEmriId: number | null = null): Promise<number | null> {
  const satir = await db.tek<{ id: number }>(
    `SELECT hurda_nedeni_id AS id FROM uretim_sayimi s
      WHERE emir_id = $1 AND tur = 'hurda' AND adet > 0 AND is_emri_id IS NOT DISTINCT FROM ${ADIM_IS_EMRI('s.emir_id', '$2')}
      ORDER BY id DESC LIMIT 1`,
    [emirId, isEmriId],
  );
  return satir?.id ?? null;
}

// Her emrin son olayı: çalışma durumu buradan türer (olay yoksa çalışıyor).
export function sonOlaylariGetir(db: Db, emirIdleri: readonly number[]): Promise<OlaySatiri[]> {
  return db.sorgu<OlaySatiri>(
    `SELECT DISTINCT ON (emir_id) emir_id AS "emirId", olay, durus_nedeni_id AS "durusNedeniId", ${ISO('zaman')} AS zaman
       FROM uretim_olayi_gecerli o WHERE emir_id = ANY($1::int[]) AND olay <> 'ayar'
        AND is_emri_id IS NOT DISTINCT FROM ${TERMINAL_IS_EMRI('o.emir_id')}
      ORDER BY emir_id, id DESC`,
    [[...emirIdleri]],
  );
}

// Son olayı durdurma olan adımların duruş nedeni; nedeni yazılmamış ya da durmayan adım gelmez.
export function adimDurusNedenleri(db: Db, isEmriIdleri: readonly number[]): Promise<{ isEmriId: number; durusNedeniId: number }[]> {
  if (isEmriIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT i.id AS "isEmriId", o.durus_nedeni_id AS "durusNedeniId"
       FROM unnest($1::int[]) AS i(id)
       JOIN LATERAL (SELECT olay, durus_nedeni_id FROM uretim_olayi_gecerli WHERE is_emri_id = i.id AND olay <> 'ayar' ORDER BY id DESC LIMIT 1) o
         ON o.olay = 'durdur' AND o.durus_nedeni_id IS NOT NULL`,
    [[...isEmriIdleri]],
  );
}

// Sıradaki işin (iş emirli emirde sıradaki iş emri) ayarı yazılmış mı.
export async function ayarVarMi(db: Db, emirId: number, isEmriId: number | null = null): Promise<boolean> {
  const satir = await db.tek<{ var: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM uretim_olayi o WHERE o.emir_id = $1 AND o.olay = 'ayar'
       AND o.is_emri_id IS NOT DISTINCT FROM ${ADIM_IS_EMRI('o.emir_id', '$2')}) AS var`,
    [emirId, isEmriId],
  );
  return satir?.var ?? false;
}

export interface SureOlaySatiri {
  olay: 'duraklat' | 'durdur' | 'devam' | 'ayar';
  zaman: string;
}

export function isEmriOlaylari(db: Db, isEmriId: number): Promise<SureOlaySatiri[]> {
  return db.sorgu<SureOlaySatiri>(
    `SELECT olay, ${ISO('zaman')} AS zaman FROM uretim_olayi WHERE is_emri_id = $1 ORDER BY zaman, id`, [isEmriId],
  );
}

export interface SureSayimSatiri {
  tur: 'saglam' | 'hurda';
  adet: number;
  duzeltme: boolean;
  zaman: string;
}

export function isEmriSayimlari(db: Db, isEmriId: number): Promise<SureSayimSatiri[]> {
  return db.sorgu<SureSayimSatiri>(
    `SELECT tur, adet, duzeltme, ${ISO('zaman')} AS zaman FROM uretim_sayimi WHERE is_emri_id = $1 AND tur IN ('saglam', 'hurda')
      ORDER BY zaman, id`, [isEmriId],
  );
}

export function kayitlariGetir(db: Db, emirId: number): Promise<KayitSatiri[]> {
  return db.sorgu<KayitSatiri>(
    `SELECT b.id, b."emirId", b."kisiId", b."istasyonId", b.olay, b."saglamAdet", b.adet, b."durusNedeniId", b."hurdaNedeniId",
            b."kararVerenId", ${ISO('b.an')} AS zaman FROM (
       SELECT k.id::bigint * 3 AS id, k.emir_id AS "emirId", k.kisi_id AS "kisiId", k.istasyon_id AS "istasyonId", k.olay,
              k.saglam_adet AS "saglamAdet", NULL::int AS adet, NULL::int AS "durusNedeniId", NULL::int AS "hurdaNedeniId",
              NULL::int AS "kararVerenId", k.zaman AS an, CASE k.olay WHEN 'baslat' THEN 0 ELSE 2 END AS sira
         FROM uretim_kaydi k WHERE k.emir_id = $1
       UNION ALL
       SELECT o.id::bigint * 3 + 1, o.emir_id, o.kisi_id, o.istasyon_id, o.olay, NULL, NULL, o.durus_nedeni_id, NULL, NULL, o.zaman, 1
         FROM uretim_olayi_gecerli o WHERE o.emir_id = $1
       UNION ALL
       SELECT s.id::bigint * 3 + 2, s.emir_id, s.kisi_id, s.istasyon_id,
              CASE WHEN s.tur = 'hurda' THEN 'hurda' WHEN s.tur = 'red' THEN 'kalite_red' WHEN ${AYIRMA_SATIRI} THEN 'kalite_ayirma' WHEN s.karar THEN 'kalite_onay' ELSE 'duzeltme' END,
              NULL, CASE WHEN ${AYIRMA_SATIRI} THEN -s.adet ELSE s.adet END, NULL, s.hurda_nedeni_id, s.karar_veren_kisi_id, COALESCE(s.karar_zamani, s.zaman), 1
         FROM (SELECT s.*, ${KARAR_SATIRI} AS karar
                 FROM uretim_sayimi s WHERE s.emir_id = $1 AND (s.tur IN ('hurda', 'red') OR (s.tur = 'saglam' AND s.duzeltme))) s
     ) b ORDER BY b.an, b.sira, b.id`,
    [emirId],
  );
}

// Arşivdeki silinmiş malzeme kartlarının bu modüldeki izi (2114c); malzemeler kablolamadan okur.
export async function malzemeKartiIzleri(db: Db, kartlar: readonly MalzemeKartiAnahtari[]): Promise<MalzemeKartiIzi[]> {
  if (kartlar.length === 0) return [];
  return db.sorgu<MalzemeKartiIzi>(
    `WITH k AS (SELECT * FROM unnest($1::int[], $2::text[], $3::text[]) AS k(no, kod, kimlik))
     SELECT k.no, 'İş emri (düğüm)' AS kayit, 'kesin' AS tur, count(*)::int AS adet, min(t.id)::text AS ornek
       FROM k JOIN uretim_emirleri_is_emri t ON t.dugum_malzeme_id = k.no GROUP BY k.no
      UNION ALL
     SELECT k.no, 'İş emri bileşeni' AS kayit, 'kesin' AS tur, count(*)::int AS adet, min(t.id)::text AS ornek
       FROM k JOIN uretim_emirleri_is_emri_bileseni t ON t.malzeme_no = k.no GROUP BY k.no
      UNION ALL
     SELECT k.no, 'Üretim emri' AS kayit, 'kesin' AS tur, count(*)::int AS adet, min(t.id)::text AS ornek
       FROM k JOIN uretim_emri t ON t.malzeme_no = k.no GROUP BY k.no`,
    [...malzemeKartiIzParametreleri(kartlar)],
  );
}

// 4359: silinemeyen kartı kullanan üretim emirleri (emrin ürünü, iş emri düğümü ya da iş emri bileşeni); en yeni 3 örnek. Yalnız okur.
export async function kartEmirKullanimi(db: Db, kartNo: number): Promise<{ adet: number; ornekler: { id: number; emirNo: string }[] }> {
  const r = await db.tek<{ adet: number; ornekler: { id: number; emirNo: string }[] }>(
    `WITH e AS (
       SELECT id FROM uretim_emri WHERE malzeme_no = $1
        UNION SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE dugum_malzeme_id = $1
        UNION SELECT i.uretim_emri_id FROM uretim_emirleri_is_emri_bileseni b JOIN uretim_emirleri_is_emri i ON i.id = b.is_emri_id WHERE b.malzeme_no = $1)
     SELECT (SELECT count(*)::int FROM e) AS adet,
            COALESCE((SELECT json_agg(json_build_object('id', u.id, 'emirNo', u.emir_no) ORDER BY u.id DESC)
                        FROM (SELECT u.id, u.emir_no FROM uretim_emri u JOIN e ON e.id = u.id ORDER BY u.id DESC LIMIT 3) u), '[]'::json) AS ornekler`,
    [kartNo],
  );
  return r ?? { adet: 0, ornekler: [] };
}

// 4275 madde 3: elle girişin anı adımın (ya da emrin) başlamasından önceyse başlama o ana çekilir; yalnız geriye. Eski başlama iz için döner.
export async function baslamayiOneCek(db: Db, emirId: number, isEmriId: number, an: string): Promise<string | null> {
  const adim = await db.tek<{ eski: string }>(
    `UPDATE uretim_emirleri_is_emri i SET baslama = $2::timestamptz, surum = i.surum + 1
       FROM (SELECT id, baslama FROM uretim_emirleri_is_emri WHERE id = $1 FOR UPDATE) e
      WHERE i.id = e.id AND e.baslama > $2::timestamptz RETURNING ${ISO('e.baslama')} AS eski`,
    [isEmriId, an],
  );
  await db.sorgu('UPDATE uretim_emri SET baslama = $2::timestamptz, surum = surum + 1 WHERE id = $1 AND baslama > $2::timestamptz', [emirId, an]);
  return adim?.eski ?? null;
}

// 4612 a: silinen teklifin projesi emre bağlıysa arşive gitmez (iptal emir de bağdır).
export async function projeyeBagliEmirVarMi(db: Db, projeId: number): Promise<boolean> {
  return (await db.tek('SELECT 1 AS var FROM uretim_emri WHERE proje_id = $1 LIMIT 1', [projeId])) !== null;
}
