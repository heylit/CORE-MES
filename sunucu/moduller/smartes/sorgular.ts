import type { GonderimFarki } from './elle-gonderim/kurallar.ts';
import type { Db } from '#cekirdek/db.ts';
import type { TabloSatiri } from './soap.ts';
import { siralamaSql } from '#cekirdek/liste.ts';
import type { Dilim, SiralamaIstegi, SiralamaSutunu, SiralamaTanimi } from '#cekirdek/liste.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import { bilgiKodu } from './kurallar.ts';
import type {
  AlarmlarSorgusu, AmbarHareketleriSorgusu, DuruslarSorgusu, FireHareketleriSorgusu, IsEmriDurumlariSorgusu, KaliteOlcumleriSorgusu,
} from '#paylasilan/sozlesme/smartes.ts';
import type {
  AlarmKaydi, AmbarKaydi, CozulenKullanici, DurusKaydi, EslemeTuru, HareketIzi, YeniHareket, IlerlemeKaydi, IsEmriDurumuKaydi, KaliteKaydi, ListeKaydi, ListeTuru, MakineDurumu, MakineOkumasi,
  OkumaKaynagi, RedKaydi, TanimIzi, TanimKaydi, TanimTuru, CevrimKaydi, HesapTuru, OeeKaydi, AynaDurumu, AynaOkumaDurumu, AynaSatiri, AlimSatiri, KapanisSatiri, TezgahSatiri,
} from './kurallar.ts';

/* ---------------- eşleme ---------------- */

export interface EslemeSatiri {
  tmiId: number;
  smartesKod: string;
  surum: number;
}

export function eslemeler(db: Db, tur: EslemeTuru): Promise<EslemeSatiri[]> {
  return db.sorgu<EslemeSatiri>(
    'SELECT tmi_id AS "tmiId", smartes_kod AS "smartesKod", surum FROM smartes_esleme WHERE tur = $1 ORDER BY tmi_id',
    [tur],
  );
}

export function eslemeKilitle(db: Db, tur: EslemeTuru, tmiId: number): Promise<EslemeSatiri | null> {
  return db.tek<EslemeSatiri>(
    'SELECT tmi_id AS "tmiId", smartes_kod AS "smartesKod", surum FROM smartes_esleme WHERE tur = $1 AND tmi_id = $2 FOR UPDATE',
    [tur, tmiId],
  );
}

export async function eslemeEkle(db: Db, tur: EslemeTuru, tmiId: number, kod: string, kisiId: number): Promise<number> {
  const r = await db.tek<{ surum: number }>(
    `INSERT INTO smartes_esleme (tur, tmi_id, smartes_kod, guncelleyen_kisi_id) VALUES ($1, $2, $3, $4)
     ON CONFLICT (tur, tmi_id) DO NOTHING RETURNING surum`,
    [tur, tmiId, kod, kisiId],
  );
  return r?.surum ?? 0;
}

// Kod değişmediyse satıra yazılmaz, sürüm artmaz: açık başka formlar boşuna 409 almasın. Sürüm yine denetlenir.
export async function eslemeGuncelle(db: Db, tur: EslemeTuru, tmiId: number, kod: string, kisiId: number, surum: number): Promise<number | null> {
  const r = await db.tek<{ surum: number | null }>(
    `WITH hedef AS (
       SELECT surum, smartes_kod FROM smartes_esleme WHERE tur = $1 AND tmi_id = $2 AND surum = $5 FOR UPDATE
     ), guncel AS (
       UPDATE smartes_esleme e SET smartes_kod = $3, guncelleyen_kisi_id = $4, guncelleme = now(), surum = e.surum + 1
       FROM hedef WHERE e.tur = $1 AND e.tmi_id = $2 AND hedef.smartes_kod <> $3 RETURNING e.surum
     )
     SELECT COALESCE((SELECT surum FROM guncel), (SELECT surum FROM hedef)) AS surum`,
    [tur, tmiId, kod, kisiId, surum],
  );
  return r?.surum ?? null;
}

export async function eslemeSil(db: Db, tur: EslemeTuru, tmiId: number, surum: number): Promise<boolean> {
  const r = await db.sorgu('DELETE FROM smartes_esleme WHERE tur = $1 AND tmi_id = $2 AND surum = $3 RETURNING 1', [tur, tmiId, surum]);
  return r.length > 0;
}

/* ---------------- okuma ---------------- */

export interface OkumaSatiri {
  kaynak: OkumaKaynagi;
  sonBitis: Date | null;
  sonDeneme: Date;
  sonSonuc: 'tamam' | 'hata';
  sonHata: string | null;
  okunan: number | null;
  kimliksiz: number | null;
}

const OKUMA_ALANLARI = `kaynak, son_bitis AS "sonBitis", son_deneme AS "sonDeneme", son_sonuc AS "sonSonuc", son_hata AS "sonHata", okunan, kimliksiz`;

export function okuma(db: Db, kaynak: OkumaKaynagi): Promise<OkumaSatiri | null> {
  return db.tek<OkumaSatiri>(`SELECT ${OKUMA_ALANLARI} FROM smartes_okuma WHERE kaynak = $1`, [kaynak]);
}

export interface OkumaOzeti {
  kaynak: OkumaKaynagi;
  sonBitis: string | null;
  sonDeneme: string;
  sonSonuc: 'tamam' | 'hata';
  sonHata: string | null;
  okunan: number | null;
  kimliksiz: number | null;
}

export function okumalar(db: Db): Promise<OkumaOzeti[]> {
  return db.sorgu<OkumaOzeti>(
    `SELECT kaynak, ${zamanMetni('son_bitis')} AS "sonBitis", ${zamanMetni('son_deneme')} AS "sonDeneme", son_sonuc AS "sonSonuc",
       son_hata AS "sonHata", okunan, kimliksiz FROM smartes_okuma ORDER BY kaynak`,
  );
}

export async function okumaBasarili(db: Db, kaynak: OkumaKaynagi, sonBitis: Date, zaman: Date, okunan: number, kimliksiz: number): Promise<void> {
  await db.sorgu(
    `INSERT INTO smartes_okuma (kaynak, son_bitis, son_deneme, son_sonuc, son_hata, okunan, kimliksiz) VALUES ($1, $2, $3, 'tamam', NULL, $4, $5)
     ON CONFLICT (kaynak) DO UPDATE SET son_bitis = EXCLUDED.son_bitis, son_deneme = EXCLUDED.son_deneme, son_sonuc = 'tamam', son_hata = NULL,
       okunan = EXCLUDED.okunan, kimliksiz = EXCLUDED.kimliksiz`,
    [kaynak, sonBitis, zaman, okunan, kimliksiz],
  );
}

// Pencere ilerlemez: sonraki tur aynı aralığı yeniden ister.
export async function okumaHatali(db: Db, kaynak: OkumaKaynagi, zaman: Date, hata: string): Promise<void> {
  await db.sorgu(
    `INSERT INTO smartes_okuma (kaynak, son_bitis, son_deneme, son_sonuc, son_hata) VALUES ($1, NULL, $2, 'hata', $3)
     ON CONFLICT (kaynak) DO UPDATE SET son_deneme = EXCLUDED.son_deneme, son_sonuc = 'hata', son_hata = EXCLUDED.son_hata`,
    [kaynak, zaman, hata],
  );
}

// Atlanan pencere (KD-044): okuma ilerler ama sonuç "hata" kalır ki atlama ekranda görünsün; sonraki başarılı okuma temizler.
export async function okumaAtlandi(db: Db, kaynak: OkumaKaynagi, sonBitis: Date, zaman: Date, hata: string): Promise<void> {
  await db.sorgu(
    `INSERT INTO smartes_okuma (kaynak, son_bitis, son_deneme, son_sonuc, son_hata) VALUES ($1, $2, $3, 'hata', $4)
     ON CONFLICT (kaynak) DO UPDATE SET son_bitis = EXCLUDED.son_bitis, son_deneme = EXCLUDED.son_deneme, son_sonuc = 'hata',
       son_hata = EXCLUDED.son_hata`,
    [kaynak, sonBitis, zaman, hata],
  );
}

/* ---------------- okunan kayıtlar ---------------- */

const ham = (k: { ham: unknown }): string => JSON.stringify(k.ham);

// Yeniden okunan kayıt sayılarıyla güncellenir; işaret durumu korunur.
export async function isEmriDurumuYaz(db: Db, k: IsEmriDurumuKaydi, zaman: Date): Promise<void> {
  await db.sorgu(
    `INSERT INTO smartes_is_emri_durumu (smartes_id, is_emri_no, erp_id, istasyon_kodu, operasyon_kodu, makine_kodu, stok_no, saglam, red,
       makine_saglam, makine_red, baslangic, bitis, bitti, erp_saglam, erp_red, ham, ilk_okuma, son_okuma)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17::jsonb, $18, $18)
     ON CONFLICT (smartes_id) DO UPDATE SET is_emri_no = EXCLUDED.is_emri_no, erp_id = EXCLUDED.erp_id, istasyon_kodu = EXCLUDED.istasyon_kodu,
       operasyon_kodu = EXCLUDED.operasyon_kodu, makine_kodu = EXCLUDED.makine_kodu, stok_no = EXCLUDED.stok_no, saglam = EXCLUDED.saglam,
       red = EXCLUDED.red, makine_saglam = EXCLUDED.makine_saglam, makine_red = EXCLUDED.makine_red, baslangic = EXCLUDED.baslangic,
       bitis = EXCLUDED.bitis, bitti = EXCLUDED.bitti, erp_saglam = EXCLUDED.erp_saglam, erp_red = EXCLUDED.erp_red, ham = EXCLUDED.ham,
       son_okuma = EXCLUDED.son_okuma`,
    [k.smartesId, k.isEmriNo, k.erpId, k.istasyonKodu, k.operasyonKodu, k.makineKodu, k.stokNo, k.saglam, k.red, k.makineSaglam, k.makineRed,
      k.baslangic, k.bitis, k.bitti, k.erpSaglam, k.erpRed, ham(k), zaman],
  );
}

export async function durusYaz(db: Db, k: DurusKaydi, zaman: Date): Promise<void> {
  await db.sorgu(
    `INSERT INTO smartes_durus (smartes_id, makine_kodu, neden_kodu, is_emri_no, baslangic, bitis, ham, ilk_okuma, son_okuma)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $8)
     ON CONFLICT (smartes_id) DO UPDATE SET makine_kodu = EXCLUDED.makine_kodu, neden_kodu = EXCLUDED.neden_kodu, is_emri_no = EXCLUDED.is_emri_no,
       baslangic = EXCLUDED.baslangic, bitis = EXCLUDED.bitis, ham = EXCLUDED.ham, son_okuma = EXCLUDED.son_okuma`,
    [k.smartesId, k.makineKodu, k.nedenKodu, k.isEmriNo, k.baslangic, k.bitis, ham(k), zaman],
  );
}

export async function alarmYaz(db: Db, k: AlarmKaydi, zaman: Date): Promise<void> {
  await db.sorgu(
    `INSERT INTO smartes_alarm (smartes_id, makine_kodu, alarm_kodu, aciklama, baslangic, bitis, ham, ilk_okuma, son_okuma)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $8)
     ON CONFLICT (smartes_id) DO UPDATE SET makine_kodu = EXCLUDED.makine_kodu, alarm_kodu = EXCLUDED.alarm_kodu, aciklama = EXCLUDED.aciklama,
       baslangic = EXCLUDED.baslangic, bitis = EXCLUDED.bitis, ham = EXCLUDED.ham, son_okuma = EXCLUDED.son_okuma`,
    [k.smartesId, k.makineKodu, k.alarmKodu, k.aciklama, k.baslangic, k.bitis, ham(k), zaman],
  );
}

/* ---------------- giden kutusu ---------------- */

export interface GidenSatiri {
  isEmriId: number;
  smartesIsEmriNo: string;
  ozet: string | null;
  denenenOzet: string | null;
  durum: 'gonderildi' | 'hata' | 'kapandi';
  ardisikHata: number;
  sonrakiDeneme: Date | null;
  sonHata: string | null;
  // Gönderilmiş değerle bugünkü değer arasındaki fark; gönderim turu yazar, başarılı gönderim ve kapanış siler.
  fark: GonderimFarki[] | null;
  // Elle eşlenmiş kaydın SmartES kimliği, operasyonu ve tarihi; CORE'un açtığı kayıtta null.
  smartesId: number | null;
  operasyon: string | null;
  smartesTarihi: Date | null;
  // SmartES'e atılan çağrı sayısı; çağrı atılmadan bekleyen adımda artmaz.
  denemeSayisi: number;
}

const GIDEN_ALANLARI = `is_emri_id AS "isEmriId", smartes_is_emri_no AS "smartesIsEmriNo", ozet, denenen_ozet AS "denenenOzet", durum,
  deneme_sayisi AS "denemeSayisi", ardisik_hata AS "ardisikHata", sonraki_deneme AS "sonrakiDeneme", son_hata AS "sonHata", fark,
  smartes_id::float8 AS "smartesId", operasyon, smartes_tarihi AS "smartesTarihi"`;

export function gidenSatirlari(db: Db, idler: readonly number[], kilit = false): Promise<GidenSatiri[]> {
  if (idler.length === 0) return Promise.resolve([]);
  return db.sorgu<GidenSatiri>(`SELECT ${GIDEN_ALANLARI} FROM smartes_giden WHERE is_emri_id = ANY($1::int[])${kilit ? ' FOR UPDATE' : ''}`, [idler]);
}

// Sürüm kurulurken birikmiş kapanış kişi istemeden gitmez (5424).
const ESKI_ACIK_DEGIL = 'NOT EXISTS (SELECT 1 FROM smartes_eski_acik e WHERE e.is_emri_id = smartes_giden.is_emri_id AND e.istendi IS NULL)';

// Gönderilmiş ama artık gönderim listesinde olmayan (bitmiş, iptal, taslağa dönmüş) iş emirleri: kapanış bildirimi bekler.
// Özetinde `haric` imi geçen satır (eşleşmemiş eski gönderim) kapanmaz ve sınırı doldurmaz. Elle eşlenen kaydı SmartES'te başkası açmıştır,
// CORE kapatmaz (5099).
export function kapanacaklar(db: Db, listedekiler: readonly number[], simdi: Date, sinir: number | null, haric: string): Promise<GidenSatiri[]> {
  return db.sorgu<GidenSatiri>(
    `SELECT ${GIDEN_ALANLARI} FROM smartes_giden
     WHERE NOT (is_emri_id = ANY($1::int[])) AND (durum = 'gonderildi' OR (durum = 'hata' AND ozet IS NOT NULL AND sonraki_deneme <= $2))
       AND strpos(coalesce(ozet, ''), $4) = 0 AND smartes_id IS NULL
       AND ${ESKI_ACIK_DEGIL}
     ORDER BY son_deneme, is_emri_id LIMIT $3::int`,
    [listedekiler, simdi, sinir, haric],
  );
}

// 5099: CORE'da silinmiş adımlardan numarası SmartES'e sonradan başka bir adımla gitmiş olanlar.
export const numarasiYenidenKullanilan = async (db: Db, isEmriIdleri: readonly number[]): Promise<Set<number>> => new Set((await db.sorgu<{ id: number }>(
  `SELECT g.is_emri_id AS id FROM smartes_giden g WHERE g.is_emri_id = ANY($1::int[])
      AND EXISTS (SELECT 1 FROM smartes_giden y WHERE y.smartes_is_emri_no = g.smartes_is_emri_no AND y.is_emri_id > g.is_emri_id AND y.ozet IS NOT NULL)`, [isEmriIdleri])).map((x) => x.id));

// 4578: Hazırlık kapanış/adet denetimi için son gönderilen ya da kapatılan iş emirleri (salt okuma).
export function sonGidenler(db: Db, bas: Date, sinir: number): Promise<{ no: string; durum: 'gonderildi' | 'kapandi'; ozet: string | null }[]> {
  return db.sorgu(
    `SELECT smartes_is_emri_no AS no, durum, ozet FROM smartes_giden
     WHERE durum IN ('gonderildi', 'kapandi') AND son_deneme >= $1 ORDER BY son_deneme DESC, is_emri_id LIMIT $2`,
    [bas, sinir],
  );
}

// 4529 D2: özetinde `imi` geçen (16.12 numarasız gönderilmiş) kapanmamış satırlar.
export function eskiBicimGidenler(db: Db, imi: string): Promise<GidenSatiri[]> {
  return db.sorgu<GidenSatiri>(
    `SELECT ${GIDEN_ALANLARI} FROM smartes_giden WHERE durum <> 'kapandi' AND strpos(coalesce(ozet, ''), $1) > 0 ORDER BY is_emri_id`, [imi]);
}

export interface GidenDenemesi {
  isEmriId: number;
  smartesIsEmriNo: string;
  zaman: Date;
  // Hatada `sonraki` boşsa iş emri durur (kesin ret); `denenen` reddedilen alanların özetidir.
  sonuc: { tur: 'gonderildi'; ozet: string } | { tur: 'kapandi' } | { tur: 'hata'; hata: string; sonraki: Date | null; denenen: string; cagrisiz?: true };
  // Tur başında satırı vardı: istek sürerken bağ koparıldıysa satır yeniden açılmaz.
  vardi?: boolean;
}

// Hatada son başarılı özet korunur: kapanış bildirimi gönderilmiş iş emrini tanır.
export async function gidenDenemesiYaz(db: Db, d: GidenDenemesi): Promise<void> {
  const s = d.sonuc;
  if (d.vardi === true && await db.tek('SELECT 1 FROM smartes_giden WHERE is_emri_id = $1 FOR UPDATE', [d.isEmriId]) === null) return;
  await db.sorgu(
    `INSERT INTO smartes_giden AS g (is_emri_id, smartes_is_emri_no, ozet, durum, deneme_sayisi, ardisik_hata, son_deneme, son_hata, sonraki_deneme,
       denenen_ozet)
     VALUES ($1, $2, $3, $4, $9::int, CASE WHEN $4 = 'hata' THEN 1 ELSE 0 END, $5, $6, $7, $8)
     ON CONFLICT (is_emri_id) DO UPDATE SET smartes_is_emri_no = EXCLUDED.smartes_is_emri_no,
       ozet = CASE WHEN EXCLUDED.durum = 'gonderildi' THEN EXCLUDED.ozet ELSE g.ozet END,
       durum = EXCLUDED.durum, deneme_sayisi = g.deneme_sayisi + $9::int,
       ardisik_hata = CASE WHEN EXCLUDED.durum = 'hata' THEN g.ardisik_hata + 1 ELSE 0 END,
       son_deneme = EXCLUDED.son_deneme, son_hata = EXCLUDED.son_hata, sonraki_deneme = EXCLUDED.sonraki_deneme, denenen_ozet = EXCLUDED.denenen_ozet,
       fark = CASE WHEN EXCLUDED.durum = 'hata' THEN g.fark END`,
    [d.isEmriId, d.smartesIsEmriNo, s.tur === 'gonderildi' ? s.ozet : null, s.tur, d.zaman, s.tur === 'hata' ? s.hata : null,
      s.tur === 'hata' ? s.sonraki : null, s.tur === 'hata' ? s.denenen : null, s.tur === 'hata' && s.cagrisiz === true ? 0 : 1],
  );
  // Kabul edilen iş SmartES'te açıktır: bekletme için kapatıldığı izi biter.
  if (s.tur === 'gonderildi') await db.sorgu('DELETE FROM smartes_bekletme WHERE is_emri_id = $1', [d.isEmriId]);
}

// 4651: proje beklemesi deneme değildir: deneme ve ardışık hata sayısı artmaz, sonraki tur yeniden bakılır. Satır yoksa sayılar 0 açılır.
export async function projeBeklemesiYaz(db: Db, d: { isEmriId: number; smartesIsEmriNo: string; zaman: Date; ileti: string; denenen: string }): Promise<void> {
  await db.sorgu(
    `INSERT INTO smartes_giden AS g (is_emri_id, smartes_is_emri_no, ozet, durum, deneme_sayisi, ardisik_hata, son_deneme, son_hata, sonraki_deneme, denenen_ozet)
     VALUES ($1, $2, NULL, 'hata', 0, 0, $3, $4, $3, $5)
     ON CONFLICT (is_emri_id) DO UPDATE SET smartes_is_emri_no = EXCLUDED.smartes_is_emri_no, durum = 'hata', son_hata = EXCLUDED.son_hata,
       sonraki_deneme = EXCLUDED.sonraki_deneme, denenen_ozet = EXCLUDED.denenen_ozet`,
    [d.isEmriId, d.smartesIsEmriNo, d.zaman, d.ileti, d.denenen],
  );
}

/* ---------------- ekran listeleri ---------------- */

export interface Sayilar {
  isEmriDurumu: number;
  durus: number;
  alarm: number;
  gidenGonderilen: number;
  gidenHatali: number;
}

export async function sayilar(db: Db): Promise<Sayilar> {
  const r = await db.tek<Sayilar>(
    `SELECT (SELECT count(*) FROM smartes_is_emri_durumu)::int AS "isEmriDurumu",
       (SELECT count(*) FROM smartes_durus)::int AS durus,
       (SELECT count(*) FROM smartes_alarm)::int AS alarm,
       (SELECT count(*) FROM smartes_giden WHERE durum = 'gonderildi')::int AS "gidenGonderilen",
       (SELECT count(*) FROM smartes_giden WHERE durum = 'hata' AND ${ESKI_ACIK_DEGIL})::int AS "gidenHatali"`,
  );
  if (r === null) throw new Error('Sayılar okunamadı.');
  return r;
}

export function isEmriDurumuSay(db: Db): Promise<number> {
  return db.tek<{ n: number }>('SELECT count(*)::int AS n FROM smartes_is_emri_durumu').then((r) => r?.n ?? 0);
}

// SmartES'ten gelen kayıtta her alan boş olabilir; boş değer iki yönde de sondadır. Sıra verilmezse en yeni kayıt üsttedir.
const gelenMetin = (sql: string): SiralamaSutunu => ({ sql, tur: 'metin', bosOlabilir: true });
const gelenSayi = (sql: string): SiralamaSutunu => ({ sql, tur: 'sayi', bosOlabilir: true });
const gelenZaman = (sql: string): SiralamaSutunu => ({ sql, tur: 'zaman', bosOlabilir: true });
const GELEN_YER = gelenMetin("NULLIF(concat_ws(' · ', d.istasyon_kodu, d.makine_kodu), '')");
type Alan<S extends { sirala?: string | undefined }> = NonNullable<S['sirala']>;

const URETIM_SIRALAMASI: SiralamaTanimi<Alan<IsEmriDurumlariSorgusu>> = {
  sutunlar: {
    isEmriNo: gelenMetin('d.is_emri_no'), yer: GELEN_YER, operasyon: gelenMetin('d.operasyon_kodu'), saglam: gelenSayi('d.saglam'), red: gelenSayi('d.red'),
    zaman: gelenZaman('d.baslangic'),
  },
  ikincil: 'd.smartes_id', varsayilan: { sutun: 'd.son_okuma', yon: 'azalan' },
};
export function isEmriDurumuSatirlari<T>(db: Db, siralama: SiralamaIstegi<Alan<IsEmriDurumlariSorgusu>>, d: Dilim): Promise<T[]> {
  return db.sorgu<T>(
    `SELECT smartes_id AS "smartesId", is_emri_no AS "isEmriNo", erp_id AS "erpId", istasyon_kodu AS "istasyonKodu", operasyon_kodu AS "operasyonKodu",
       makine_kodu AS "makineKodu", stok_no AS "stokNo", saglam, red, makine_saglam AS "makineSaglam", makine_red AS "makineRed",
       ${zamanMetni('baslangic')} AS baslangic, ${zamanMetni('bitis')} AS bitis, ${zamanMetni('son_okuma')} AS "sonOkuma",
       (SELECT o.durum FROM smartes_adet_onayi o WHERE o.smartes_id = d.smartes_id ORDER BY (o.durum = 'bekliyor') DESC, o.id DESC LIMIT 1) AS onay,
       ${baglanamamaSql()} AS baglanamadi
     FROM smartes_is_emri_durumu d ORDER BY ${siralamaSql(URETIM_SIRALAMASI, siralama)} LIMIT $1 OFFSET $2`,
    [d.sinir, d.atla],
  );
}

// 4622 D2: alınmış emrin (aynada adımı olan no) satırı tek adıma çıkmıyorsa nedeni; TEK_GIDEN ile aynı aday kümesi (adimKaynaklari).
// Aynada adımı olmayan no (CORE'un gönderdiği ya da alınmamış emir) burada sorulmaz: null.
const baglanamamaSql = (): string => `(SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM smartes_is_emri a WHERE a.adim_id IS NOT NULL AND a.smartes_no = d.is_emri_no) THEN NULL
         WHEN k.n = 1 THEN NULL WHEN k.n > 1 THEN 'belirsiz'
         WHEN ${operasyonKoduSql('d.operasyon_kodu')} = '' THEN 'kod-yok' ELSE 'kod-tutmuyor' END
       FROM (SELECT count(*) AS n FROM (${adimKaynaklari('d.is_emri_no', 'd.operasyon_kodu')}) x) k)`;

// Bütün listede adıma bağlanamayan satır sayısı (ekranın üst bandı; sayfadan bağımsız). Önce aynada no'su olan satırlar süzülür.
export function baglanamayanSay(db: Db): Promise<number> {
  return db.tek<{ n: number }>(
    `SELECT count(*)::int AS n FROM smartes_is_emri_durumu d
      WHERE EXISTS (SELECT 1 FROM smartes_is_emri a WHERE a.adim_id IS NOT NULL AND a.smartes_no = d.is_emri_no)
        AND ${baglanamamaSql()} IS NOT NULL`,
  ).then((r) => r?.n ?? 0);
}

export function durusSay(db: Db): Promise<number> {
  return db.tek<{ n: number }>('SELECT count(*)::int AS n FROM smartes_durus').then((r) => r?.n ?? 0);
}

const DURUS_SIRALAMASI: SiralamaTanimi<Alan<DuruslarSorgusu>> = {
  sutunlar: {
    makine: gelenMetin('d.makine_kodu'), neden: gelenMetin('d.neden_kodu'), isEmriNo: gelenMetin('d.is_emri_no'),
    baslangic: gelenZaman('d.baslangic'), bitis: gelenZaman('d.bitis'),
  },
  ikincil: 'd.smartes_id', varsayilan: { sutun: gelenZaman('d.baslangic'), yon: 'azalan' },
};
export function durusSatirlari<T>(db: Db, siralama: SiralamaIstegi<Alan<DuruslarSorgusu>>, d: Dilim): Promise<T[]> {
  return db.sorgu<T>(
    `SELECT smartes_id AS "smartesId", makine_kodu AS "makineKodu", neden_kodu AS "nedenKodu", is_emri_no AS "isEmriNo",
       ${zamanMetni('baslangic')} AS baslangic, ${zamanMetni('bitis')} AS bitis
     FROM smartes_durus d ORDER BY ${siralamaSql(DURUS_SIRALAMASI, siralama)} LIMIT $1 OFFSET $2`,
    [d.sinir, d.atla],
  );
}

export function alarmSay(db: Db): Promise<number> {
  return db.tek<{ n: number }>('SELECT count(*)::int AS n FROM smartes_alarm').then((r) => r?.n ?? 0);
}

const ALARM_SIRALAMASI: SiralamaTanimi<Alan<AlarmlarSorgusu>> = {
  sutunlar: {
    makine: gelenMetin('d.makine_kodu'), kod: gelenMetin('d.alarm_kodu'), aciklama: gelenMetin('d.aciklama'),
    baslangic: gelenZaman('d.baslangic'), bitis: gelenZaman('d.bitis'),
  },
  ikincil: 'd.smartes_id', varsayilan: { sutun: gelenZaman('d.baslangic'), yon: 'azalan' },
};
export function alarmSatirlari<T>(db: Db, siralama: SiralamaIstegi<Alan<AlarmlarSorgusu>>, d: Dilim): Promise<T[]> {
  return db.sorgu<T>(
    `SELECT smartes_id AS "smartesId", makine_kodu AS "makineKodu", alarm_kodu AS "alarmKodu", aciklama,
       ${zamanMetni('baslangic')} AS baslangic, ${zamanMetni('bitis')} AS bitis
     FROM smartes_alarm d ORDER BY ${siralamaSql(ALARM_SIRALAMASI, siralama)} LIMIT $1 OFFSET $2`,
    [d.sinir, d.atla],
  );
}

export function gidenSay(db: Db): Promise<number> {
  return db.tek<{ n: number }>('SELECT count(*)::int AS n FROM smartes_giden').then((r) => r?.n ?? 0);
}

// 3313: bağlantı izleme. SmartES'e gidemeyen iş emirleri (hata), en eski önce; hata her zaman kendiliğinden yeniden denenir.
export function gidenHataSatirlari<T>(db: Db, sinir: number): Promise<T[]> {
  return db.sorgu<T>(
    `SELECT is_emri_id AS "isEmriId", smartes_is_emri_no AS "smartesIsEmriNo", deneme_sayisi AS "denemeSayisi",
       ${zamanMetni('son_deneme')} AS "sonDeneme", son_hata AS "neden", ${zamanMetni('sonraki_deneme')} AS "sonrakiDeneme",
       sonraki_deneme IS NULL AS durdu
     FROM smartes_giden WHERE durum = 'hata' AND ${ESKI_ACIK_DEGIL} ORDER BY son_deneme, is_emri_id LIMIT $1`,
    [sinir],
  );
}

// Duran ya da yeniden denenecek (hatalı) iş emri sıraya girer (koşullu yazma; 4651); deneme geçmişi kalır. Sonraki deneme son denemedir: ilk turda vakti gelmiştir.
// Ardışık hata sıfırlanır: Fault sınırı ve bekleme yeniden sayılır.
export async function gidenYenidenGonder(db: Db, isEmriId: number): Promise<boolean> {
  const r = await db.sorgu<{ isEmriId: number }>(
    `UPDATE smartes_giden SET sonraki_deneme = son_deneme, ardisik_hata = 0
     WHERE is_emri_id = $1 AND durum = 'hata' AND ${ESKI_ACIK_DEGIL} RETURNING is_emri_id AS "isEmriId"`,
    [isEmriId],
  );
  return r.length > 0;
}

export function gidenListeSatirlari<T>(db: Db, d: Dilim): Promise<T[]> {
  return db.sorgu<T>(
    `SELECT is_emri_id AS "isEmriId", smartes_is_emri_no AS "smartesIsEmriNo", durum, deneme_sayisi AS "denemeSayisi",
       ${zamanMetni('son_deneme')} AS "sonDeneme", son_hata AS "sonHata", ${zamanMetni('sonraki_deneme')} AS "sonrakiDeneme"
     FROM smartes_giden ORDER BY son_deneme DESC, is_emri_id DESC LIMIT $1 OFFSET $2`,
    [d.sinir, d.atla],
  );
}

// 3658: gruplu gönderim ekranı. Önce hafif satırlar (özetsiz) emir gruplamak için, sonra sayfadaki adımların ayrıntısı.
export function gidenHafifSatirlari(db: Db): Promise<{ isEmriId: number; durum: GidenSatiri['durum']; sonDeneme: Date }[]> {
  return db.sorgu('SELECT is_emri_id AS "isEmriId", durum, son_deneme AS "sonDeneme" FROM smartes_giden');
}

export interface GidenAyrintisi extends GidenSatiri { sonDeneme: Date }
export function gidenAyrintilari(db: Db, idler: readonly number[]): Promise<GidenAyrintisi[]> {
  if (idler.length === 0) return Promise.resolve([]);
  return db.sorgu<GidenAyrintisi>(
    `SELECT ${GIDEN_ALANLARI}, son_deneme AS "sonDeneme" FROM smartes_giden WHERE is_emri_id = ANY($1::int[])`, [idler]);
}

/* ---------------- kalite, hurda, ambar okuması ---------------- */

export interface AkisIzi {
  akis: string;
  sonBitis: Date | null;
  sonDeneme: Date;
  sonSonuc: 'tamam' | 'hata';
  sonHata: string | null;
  okunan: number | null;
  kimliksiz: number | null;
}

export function akisIzi(db: Db, akis: string): Promise<AkisIzi | null> {
  return db.tek<AkisIzi>(
    `SELECT akis, son_bitis AS "sonBitis", son_deneme AS "sonDeneme", son_sonuc AS "sonSonuc", son_hata AS "sonHata", okunan, kimliksiz
     FROM smartes_akis_izi WHERE akis = $1`,
    [akis],
  );
}

export interface AkisIziOzeti {
  akis: string;
  sonDeneme: string;
  sonSonuc: 'tamam' | 'hata';
  sonHata: string | null;
}

export function akisIzleri(db: Db): Promise<AkisIziOzeti[]> {
  return db.sorgu<AkisIziOzeti>(
    `SELECT akis, ${zamanMetni('son_deneme')} AS "sonDeneme", son_sonuc AS "sonSonuc", son_hata AS "sonHata" FROM smartes_akis_izi ORDER BY akis`,
  );
}

export async function akisBasarili(db: Db, akis: string, sonBitis: Date | null, zaman: Date, okunan: number | null, kimliksiz: number | null): Promise<void> {
  await db.sorgu(
    `INSERT INTO smartes_akis_izi (akis, son_bitis, son_deneme, son_sonuc, son_hata, okunan, kimliksiz) VALUES ($1, $2, $3, 'tamam', NULL, $4, $5)
     ON CONFLICT (akis) DO UPDATE SET son_bitis = EXCLUDED.son_bitis, son_deneme = EXCLUDED.son_deneme, son_sonuc = 'tamam', son_hata = NULL,
       okunan = EXCLUDED.okunan, kimliksiz = EXCLUDED.kimliksiz`,
    [akis, sonBitis, zaman, okunan, kimliksiz],
  );
}

// Pencere ilerlemez (son_bitis olduğu gibi kalır): sonraki tur aynı aralığı yeniden ister.
export async function akisHatali(db: Db, akis: string, zaman: Date, hata: string): Promise<void> {
  await db.sorgu(
    `INSERT INTO smartes_akis_izi (akis, son_bitis, son_deneme, son_sonuc, son_hata) VALUES ($1, NULL, $2, 'hata', $3)
     ON CONFLICT (akis) DO UPDATE SET son_deneme = EXCLUDED.son_deneme, son_sonuc = 'hata', son_hata = EXCLUDED.son_hata`,
    [akis, zaman, hata],
  );
}

// Atlanan pencere (KD-044): okuma ilerler ama sonuç "hata" kalır ki atlama görünsün; sonraki başarılı okuma temizler.
export async function akisAtlandi(db: Db, akis: string, sonBitis: Date, zaman: Date, hata: string): Promise<void> {
  await db.sorgu(
    `INSERT INTO smartes_akis_izi (akis, son_bitis, son_deneme, son_sonuc, son_hata) VALUES ($1, $2, $3, 'hata', $4)
     ON CONFLICT (akis) DO UPDATE SET son_bitis = EXCLUDED.son_bitis, son_deneme = EXCLUDED.son_deneme, son_sonuc = 'hata', son_hata = EXCLUDED.son_hata`,
    [akis, sonBitis, zaman, hata],
  );
}

export async function redYaz(db: Db, k: RedKaydi, zaman: Date): Promise<void> {
  await db.sorgu(
    `INSERT INTO smartes_red (smartes_id, is_emri_no, istasyon_kodu, makine_kodu, stok_no, adet, neden_kodu, neden, zaman, ham, ilk_okuma, son_okuma)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $11)
     ON CONFLICT (smartes_id) DO UPDATE SET is_emri_no = EXCLUDED.is_emri_no, istasyon_kodu = EXCLUDED.istasyon_kodu, makine_kodu = EXCLUDED.makine_kodu,
       stok_no = EXCLUDED.stok_no, adet = EXCLUDED.adet, neden_kodu = EXCLUDED.neden_kodu, neden = EXCLUDED.neden, zaman = EXCLUDED.zaman,
       ham = EXCLUDED.ham, son_okuma = EXCLUDED.son_okuma`,
    [k.smartesId, k.isEmriNo, k.istasyonKodu, k.makineKodu, k.stokNo, k.adet, k.nedenKodu, k.neden, k.zaman, ham(k), zaman],
  );
}

export async function ambarYaz(db: Db, k: AmbarKaydi, zaman: Date): Promise<void> {
  await db.sorgu(
    `INSERT INTO smartes_ambar_hareketi (smartes_id, is_emri_no, stok_no, ambar_kodu, hareket_turu, miktar, zaman, ham, ilk_okuma, son_okuma)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $9)
     ON CONFLICT (smartes_id) DO UPDATE SET is_emri_no = EXCLUDED.is_emri_no, stok_no = EXCLUDED.stok_no, ambar_kodu = EXCLUDED.ambar_kodu,
       hareket_turu = EXCLUDED.hareket_turu, miktar = EXCLUDED.miktar, zaman = EXCLUDED.zaman, ham = EXCLUDED.ham, son_okuma = EXCLUDED.son_okuma`,
    [k.smartesId, k.isEmriNo, k.stokNo, k.ambarKodu, k.hareketTuru, k.miktar, k.zaman, ham(k), zaman],
  );
}

export async function kaliteYaz(db: Db, k: KaliteKaydi, zaman: Date): Promise<void> {
  await db.sorgu(
    `INSERT INTO smartes_kalite_kontrol (smartes_id, is_emri_no, stok_no, istasyon_kodu, makine_kodu, olcum_adi, olcum_degeri, sonuc, zaman, ham, ilk_okuma, son_okuma)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $11)
     ON CONFLICT (smartes_id) DO UPDATE SET is_emri_no = EXCLUDED.is_emri_no, stok_no = EXCLUDED.stok_no, istasyon_kodu = EXCLUDED.istasyon_kodu,
       makine_kodu = EXCLUDED.makine_kodu, olcum_adi = EXCLUDED.olcum_adi, olcum_degeri = EXCLUDED.olcum_degeri, sonuc = EXCLUDED.sonuc,
       zaman = EXCLUDED.zaman, ham = EXCLUDED.ham, son_okuma = EXCLUDED.son_okuma`,
    [k.smartesId, k.isEmriNo, k.stokNo, k.istasyonKodu, k.makineKodu, k.olcumAdi, k.olcumDegeri, k.sonuc, k.zaman, ham(k), zaman],
  );
}

export interface KaliteAmbarSayilari {
  red: number;
  ambar: number;
  kalite: number;
}

export async function kaliteAmbarSayilari(db: Db): Promise<KaliteAmbarSayilari> {
  const r = await db.tek<KaliteAmbarSayilari>(
    `SELECT (SELECT count(*) FROM smartes_red)::int AS red, (SELECT count(*) FROM smartes_ambar_hareketi)::int AS ambar,
       (SELECT count(*) FROM smartes_kalite_kontrol)::int AS kalite`,
  );
  if (r === null) throw new Error('Sayılar okunamadı.');
  return r;
}

/* ---------------- tanım gönderimi ---------------- */

export interface TanimSatiri extends TanimIzi {
  tmiId: number;
}

export function tanimIzleri(db: Db, tur: TanimTuru): Promise<TanimSatiri[]> {
  return db.sorgu<TanimSatiri>(
    `SELECT tmi_id AS "tmiId", durum, ardisik_hata AS "ardisikHata", sonraki_deneme AS "sonrakiDeneme" FROM smartes_tanim_giden WHERE tur = $1`,
    [tur],
  );
}

// Niyet: bu kayıt için tanım isteği bir sonraki turda gidecek. Yeni satır ya da bekleme süresi dolmuş hata satırı; başka durum değişmez.
export async function tanimNiyetiYaz(db: Db, k: TanimKaydi, zaman: Date): Promise<boolean> {
  const r = await db.sorgu(
    `INSERT INTO smartes_tanim_giden AS g (tur, tmi_id, kod, durum, niyet_zamani) VALUES ($1, $2, $3, 'niyet', $4)
     ON CONFLICT (tur, tmi_id) DO UPDATE SET kod = EXCLUDED.kod, durum = 'niyet', niyet_zamani = EXCLUDED.niyet_zamani, son_hata = NULL, sonraki_deneme = NULL
     WHERE g.durum = 'hata' RETURNING 1`,
    [k.tur, k.tmiId, k.kod, zaman],
  );
  return r.length > 0;
}

export type TanimSonucu =
  | { tur: 'gonderildi' }
  | { tur: 'zaten-var' }
  | { tur: 'hata'; hata: string; sonraki: Date }
  | { tur: 'belirsiz'; hata: string };

// `istekAtildi`: sonuç bir istekten geldi (deneme sayılır). Yalnız niyet satırı sonuçlanır; başka durumdaki satır değişmez.
export async function tanimSonucuYaz(db: Db, tur: TanimTuru, tmiId: number, zaman: Date, sonuc: TanimSonucu, istekAtildi: boolean): Promise<void> {
  await db.sorgu(
    `UPDATE smartes_tanim_giden SET durum = $3, deneme_sayisi = deneme_sayisi + $4, son_deneme = $5, son_hata = $6, sonraki_deneme = $7,
       ardisik_hata = CASE WHEN $3 = 'hata' THEN ardisik_hata + 1 WHEN $3 = 'belirsiz' THEN ardisik_hata ELSE 0 END
     WHERE tur = $1 AND tmi_id = $2 AND durum = 'niyet'`,
    [tur, tmiId, sonuc.tur, istekAtildi ? 1 : 0, zaman, 'hata' in sonuc ? sonuc.hata : null, sonuc.tur === 'hata' ? sonuc.sonraki : null],
  );
}

export interface TanimSayilari {
  gonderilen: number;
  hatali: number;
}

export async function tanimSayilari(db: Db): Promise<TanimSayilari> {
  const r = await db.tek<TanimSayilari>(
    `SELECT count(*) FILTER (WHERE durum IN ('gonderildi', 'zaten-var'))::int AS gonderilen,
       count(*) FILTER (WHERE durum IN ('hata', 'belirsiz'))::int AS hatali FROM smartes_tanim_giden`,
  );
  if (r === null) throw new Error('Sayılar okunamadı.');
  return r;
}

/* ---------------- Canlı makine panosu: makinenin son okuması, durum değişimleri, iş emri ilerlemesi ---------------- */

// Tek deyim: son okuma üstüne yazılır; durum (ya da karşılığı bilinmeyen durum kodu) değiştiyse değişim satırı eklenir ve durumun
// başlangıcı o an olur. Değişmediyse başlangıç korunur.
export async function makineYaz(db: Db, m: MakineOkumasi, zaman: Date): Promise<void> {
  await db.sorgu(
    `WITH onceki AS (
       SELECT durum, durum_kodu FROM smartes_makine_durumu WHERE makine_kodu = $1 FOR UPDATE
     ), degisim AS (
       INSERT INTO smartes_makine_durum_degisimi (makine_kodu, zaman, eski, yeni, aciklama)
       SELECT $1, $19, (SELECT durum FROM onceki), $4, $20
        WHERE NOT EXISTS (SELECT 1 FROM onceki WHERE durum = $4 AND ($4 <> 'bilinmiyor' OR durum_kodu IS NOT DISTINCT FROM $5))
       RETURNING 1
     )
     INSERT INTO smartes_makine_durumu (makine_kodu, smartes_makine_id, makine_adi, durum, durum_kodu, durum_baslangic, mod, alarm, uyari, program_no,
       program_adi, sayac, sayac_toplam, eksen_hizi, eksen_orani, spindle_yuku, spindle_orani, spindle_hizi, takim_cebi, okundu)
     VALUES ($1, $2, $3, $4, $5, $19, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
     ON CONFLICT (makine_kodu) DO UPDATE SET smartes_makine_id = EXCLUDED.smartes_makine_id, makine_adi = EXCLUDED.makine_adi, durum = EXCLUDED.durum,
       durum_kodu = EXCLUDED.durum_kodu, mod = EXCLUDED.mod, alarm = EXCLUDED.alarm, uyari = EXCLUDED.uyari, program_no = EXCLUDED.program_no,
       program_adi = EXCLUDED.program_adi, sayac = EXCLUDED.sayac, sayac_toplam = EXCLUDED.sayac_toplam, eksen_hizi = EXCLUDED.eksen_hizi,
       eksen_orani = EXCLUDED.eksen_orani, spindle_yuku = EXCLUDED.spindle_yuku, spindle_orani = EXCLUDED.spindle_orani,
       spindle_hizi = EXCLUDED.spindle_hizi, takim_cebi = EXCLUDED.takim_cebi, okundu = EXCLUDED.okundu,
       durum_baslangic = CASE WHEN EXISTS (SELECT 1 FROM degisim) THEN EXCLUDED.durum_baslangic ELSE smartes_makine_durumu.durum_baslangic END`,
    [
      m.makineKodu, m.smartesMakineId, m.makineAdi, m.durum, m.durumKodu, m.mod, m.alarm, m.uyari, m.programNo, m.programAdi, m.sayac, m.sayacToplam,
      m.eksenHizi, m.eksenOrani, m.spindleYuku, m.spindleOrani, m.spindleHizi, m.takimCebi, zaman,
      m.durum === 'alarm' ? m.alarm?.slice(0, 400) ?? null : m.durum === 'bilinmiyor' ? m.durumKodu : null,
    ],
  );
}

export async function makineTuruYaz(
  db: Db, zaman: Date, t: { hata: string | null; okunan: number; makineSayisi: number; turSuresiMs: number },
): Promise<void> {
  await db.sorgu(
    `INSERT INTO smartes_makine_okuma (son_deneme, son_sonuc, son_hata, son_basarili, okunan, makine_sayisi, tur_suresi_ms)
     VALUES ($1, CASE WHEN $2::text IS NULL THEN 'tamam' ELSE 'hata' END, $2, CASE WHEN $3 > 0 THEN $1::timestamptz END, $3, $4, $5)
     ON CONFLICT (tek) DO UPDATE SET son_deneme = EXCLUDED.son_deneme, son_sonuc = EXCLUDED.son_sonuc, son_hata = EXCLUDED.son_hata,
       son_basarili = COALESCE(EXCLUDED.son_basarili, smartes_makine_okuma.son_basarili), okunan = EXCLUDED.okunan,
       makine_sayisi = EXCLUDED.makine_sayisi, tur_suresi_ms = EXCLUDED.tur_suresi_ms`,
    [zaman, t.hata, t.okunan, t.makineSayisi, t.turSuresiMs],
  );
}

export interface MakineOkumaIzi { sonBasarili: string | null; sonHata: string | null; turSuresiMs: number; okunan: number; makineSayisi: number }

export function makineOkumaIzi(db: Db): Promise<MakineOkumaIzi | null> {
  return db.tek<MakineOkumaIzi>(
    `SELECT ${zamanMetni('son_basarili')} AS "sonBasarili", son_hata AS "sonHata", tur_suresi_ms AS "turSuresiMs", okunan,
            makine_sayisi AS "makineSayisi" FROM smartes_makine_okuma`,
  );
}

export interface MakineDurumSatiri {
  makineKodu: string;
  makineAdi: string | null;
  durum: MakineDurumu;
  durumKodu: string | null;
  durumBaslangic: string;
  mod: string | null;
  alarm: string | null;
  uyari: string | null;
  programNo: string | null;
  programAdi: string | null;
  sayac: number | null;
  sayacToplam: number | null;
  eksenHizi: number | null;
  eksenOrani: number | null;
  spindleYuku: number | null;
  spindleOrani: number | null;
  spindleHizi: number | null;
  takimCebi: number | null;
  okundu: string;
}

const MAKINE_SUTUNLARI = `makine_kodu AS "makineKodu", makine_adi AS "makineAdi", durum, durum_kodu AS "durumKodu",
  ${zamanMetni('durum_baslangic')} AS "durumBaslangic", mod, alarm, uyari, program_no AS "programNo", program_adi AS "programAdi", sayac,
  sayac_toplam AS "sayacToplam", eksen_hizi AS "eksenHizi", eksen_orani AS "eksenOrani", spindle_yuku AS "spindleYuku",
  spindle_orani AS "spindleOrani", spindle_hizi AS "spindleHizi", takim_cebi AS "takimCebi", ${zamanMetni('okundu')} AS okundu`;

export function makineDurumlari(db: Db, sinir: number): Promise<MakineDurumSatiri[]> {
  return db.sorgu<MakineDurumSatiri>(`SELECT ${MAKINE_SUTUNLARI} FROM smartes_makine_durumu ORDER BY makine_kodu LIMIT $1`, [sinir]);
}

export interface MakineDegeri { makineKodu: string; durum: MakineDurumu; durumKodu: string | null; program: string | null; sayac: number | null; isMiliHizi: number | null; isMiliYuku: number | null; okundu: string }

export function makineDegerleri(db: Db): Promise<MakineDegeri[]> {
  return db.sorgu<MakineDegeri>(
    `SELECT makine_kodu AS "makineKodu", durum, durum_kodu AS "durumKodu", program_no AS program, sayac, spindle_hizi AS "isMiliHizi", spindle_yuku AS "isMiliYuku",
       ${zamanMetni('okundu')} AS okundu FROM smartes_makine_durumu ORDER BY makine_kodu LIMIT 500`,
  );
}

export function makineDurumuGetir(db: Db, makineKodu: string): Promise<MakineDurumSatiri | null> {
  return db.tek<MakineDurumSatiri>(`SELECT ${MAKINE_SUTUNLARI} FROM smartes_makine_durumu WHERE makine_kodu = $1`, [makineKodu]);
}

export interface DurumDegisimSatiri { makineKodu: string; zaman: string; eski: MakineDurumu | null; yeni: MakineDurumu; aciklama: string | null }

// Gün başından beri değişimler ve makine başına gün başından önceki son değişim (gün başındaki durum ondan bilinir), zaman sırasıyla.
export function gunDegisimleri(db: Db, gunBasi: Date, makineKodu: string | null): Promise<(DurumDegisimSatiri & { onceki: boolean })[]> {
  return db.sorgu(
    `SELECT makine_kodu AS "makineKodu", ${zamanMetni('zaman')} AS zaman, eski, yeni, aciklama, onceki FROM (
       SELECT makine_kodu, zaman, eski, yeni, aciklama, id, false AS onceki FROM smartes_makine_durum_degisimi
        WHERE zaman >= $1 AND ($2::text IS NULL OR makine_kodu = $2)
       UNION ALL
       (SELECT DISTINCT ON (makine_kodu) makine_kodu, zaman, eski, yeni, aciklama, id, true FROM smartes_makine_durum_degisimi
         WHERE zaman < $1 AND ($2::text IS NULL OR makine_kodu = $2) ORDER BY makine_kodu, zaman DESC, id DESC)
     ) d ORDER BY makine_kodu, zaman, id`,
    [gunBasi, makineKodu],
  );
}

export async function ilerlemeYaz(db: Db, kayitlar: readonly IlerlemeKaydi[], zaman: Date): Promise<void> {
  const gelen = kayitlar.map((k) => ({ is_emri_no: k.isEmriNo, tamamlanan_yuzde: k.tamamlananYuzde, tahmini_bitis: k.tahminiBitis }));
  await db.sorgu(
    `WITH yazilan AS (
       INSERT INTO smartes_is_emri_ilerleme (is_emri_no, tamamlanan_yuzde, tahmini_bitis, okundu)
       SELECT is_emri_no, tamamlanan_yuzde, tahmini_bitis, $2 FROM jsonb_to_recordset($1::jsonb) AS x(is_emri_no text, tamamlanan_yuzde numeric, tahmini_bitis timestamptz)
       ON CONFLICT (is_emri_no) DO UPDATE SET tamamlanan_yuzde = EXCLUDED.tamamlanan_yuzde, tahmini_bitis = EXCLUDED.tahmini_bitis, okundu = EXCLUDED.okundu
       RETURNING 1
     )
     INSERT INTO smartes_ilerleme_okuma (son_deneme, son_sonuc, son_hata, son_basarili) VALUES ($2, 'tamam', NULL, $2)
     ON CONFLICT (tek) DO UPDATE SET son_deneme = EXCLUDED.son_deneme, son_sonuc = 'tamam', son_hata = NULL, son_basarili = EXCLUDED.son_basarili`,
    [JSON.stringify(gelen), zaman],
  );
}

export async function ilerlemeHatali(db: Db, zaman: Date, hata: string): Promise<void> {
  await db.sorgu(
    `INSERT INTO smartes_ilerleme_okuma (son_deneme, son_sonuc, son_hata) VALUES ($1, 'hata', $2)
     ON CONFLICT (tek) DO UPDATE SET son_deneme = EXCLUDED.son_deneme, son_sonuc = 'hata', son_hata = EXCLUDED.son_hata`,
    [zaman, hata],
  );
}

export function ilerlemeOkumasi(db: Db): Promise<{ sonDeneme: Date } | null> {
  return db.tek<{ sonDeneme: Date }>('SELECT son_deneme AS "sonDeneme" FROM smartes_ilerleme_okuma');
}

export function ilerlemeler(db: Db, isEmriNolari: readonly string[]): Promise<{ isEmriNo: string; tamamlananYuzde: number | null; tahminiBitis: string | null }[]> {
  return db.sorgu(
    `SELECT is_emri_no AS "isEmriNo", tamamlanan_yuzde::float8 AS "tamamlananYuzde", ${zamanMetni('tahmini_bitis')} AS "tahminiBitis"
       FROM smartes_is_emri_ilerleme WHERE is_emri_no = ANY($1::text[])`,
    [[...isEmriNolari]],
  );
}

/* ---------------- Makine bulguları (kart 3192): yalnız okur; örnek tablosu okuma turunda yazılır ---------------- */

// Her başarılı makine okumasının izi; satır silinmez (3200 c: süresiz saklanır).
export async function ornekYaz(db: Db, m: MakineOkumasi, zaman: Date): Promise<void> {
  await db.sorgu(
    `INSERT INTO smartes_makine_ornegi (makine_kodu, zaman, durum, sayac, sayac_toplam, eksen_orani, spindle_yuku, takim_cebi, program_no)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [m.makineKodu, zaman, m.durum, m.sayac, m.sayacToplam, m.eksenOrani, m.spindleYuku, m.takimCebi, m.programNo?.slice(0, 200) ?? null],
  );
}

export interface OrnekSatiri { zaman: string; sayac: number | null; sayacToplam: number | null }

export function ornekler(db: Db, makineKodu: string, bas: Date, son: Date): Promise<OrnekSatiri[]> {
  return db.sorgu<OrnekSatiri>(
    `SELECT ${zamanMetni('zaman')} AS zaman, sayac, sayac_toplam AS "sayacToplam" FROM smartes_makine_ornegi
      WHERE makine_kodu = $1 AND zaman >= $2 AND zaman <= $3 ORDER BY zaman, id`,
    [makineKodu, bas, son],
  );
}

export interface DurusAraligi { makineKodu: string; nedenKodu: string | null; baslangic: string; bitis: string | null }

// Pencereyle kesişen SmartES duruş kayıtları (bitmemiş dahil).
export function durusAraliklari(db: Db, bas: Date, son: Date): Promise<DurusAraligi[]> {
  return db.sorgu<DurusAraligi>(
    `SELECT makine_kodu AS "makineKodu", neden_kodu AS "nedenKodu", ${zamanMetni('baslangic')} AS baslangic, ${zamanMetni('bitis')} AS bitis
       FROM smartes_durus
      WHERE makine_kodu IS NOT NULL AND baslangic IS NOT NULL AND baslangic < $2 AND (bitis IS NULL OR bitis > $1)
      ORDER BY makine_kodu, baslangic, smartes_id`,
    [bas, son],
  );
}

export interface SayimSatiri {
  isEmriNo: string | null; makineKodu: string; saglam: number | null; red: number | null; makineSaglam: number | null; makineRed: number | null; sonOkuma: string;
}

// Pencerede okunmuş iş emri durumları (makine kodu olanlar).
export function gunSayimlari(db: Db, bas: Date): Promise<SayimSatiri[]> {
  return db.sorgu<SayimSatiri>(
    `SELECT is_emri_no AS "isEmriNo", makine_kodu AS "makineKodu", saglam, red, makine_saglam AS "makineSaglam", makine_red AS "makineRed",
            ${zamanMetni('son_okuma')} AS "sonOkuma"
       FROM smartes_is_emri_durumu WHERE makine_kodu IS NOT NULL AND son_okuma >= $1 ORDER BY makine_kodu, smartes_id`,
    [bas],
  );
}

export interface AlarmTekrari { makineKodu: string; alarmKodu: string; aciklama: string | null; gunler: string[]; son: string }

// Makine ve alarm numarası başına pencerede gelen alarmlar; günler tesis saatine göre değil başlangıç anına göre listelenir (ekran biçimler).
export function alarmTekrarlari(db: Db, bas: Date): Promise<AlarmTekrari[]> {
  return db.sorgu<AlarmTekrari>(
    `SELECT makine_kodu AS "makineKodu", alarm_kodu AS "alarmKodu", max(aciklama) AS aciklama,
            array_agg(${zamanMetni('baslangic')} ORDER BY baslangic) AS gunler, ${zamanMetni('max(baslangic)')} AS son
       FROM smartes_alarm
      WHERE makine_kodu IS NOT NULL AND alarm_kodu IS NOT NULL AND baslangic >= $1
      GROUP BY makine_kodu, alarm_kodu ORDER BY makine_kodu, alarm_kodu`,
    [bas],
  );
}

// Birden çok adıma çıkan numara hangisinin olduğu bilinmediği için dönmez.
export function gidenNolari(db: Db, nolar: readonly string[]): Promise<{ isEmriId: number; no: string }[]> {
  return db.sorgu(
    `SELECT min(is_emri_id) AS "isEmriId", smartes_is_emri_no AS no FROM smartes_giden WHERE smartes_is_emri_no = ANY($1::text[])
      GROUP BY smartes_is_emri_no HAVING count(*) = 1`,
    [[...nolar]],
  );
}

export function butunIlerlemeler(db: Db): Promise<{ isEmriNo: string; tamamlananYuzde: number | null; tahminiBitis: string | null }[]> {
  return db.sorgu(
    `SELECT is_emri_no AS "isEmriNo", tamamlanan_yuzde::float8 AS "tamamlananYuzde", ${zamanMetni('tahmini_bitis')} AS "tahminiBitis"
       FROM smartes_is_emri_ilerleme WHERE tahmini_bitis IS NOT NULL AND (tamamlanan_yuzde IS NULL OR tamamlanan_yuzde < 100)`,
  );
}

/* ---------------- SmartES listeleri ve ad eşlemesi (3174) ---------------- */

export interface ListeSatiri {
  anahtar: string;
  smartesId: number | null;
  kod: string | null;
  ad: string | null;
  grup: string | null;
  operatorKaynakli: boolean | null;
  pasif: boolean | null;
  var: boolean;
  ilkGorulme: Date;
}

// Makine listesinin saklanan ham satırından tanım bilgisi. Adres (IP) alanı okunmaz: ekrana ve cevaba çıkmaz.
export interface MakineTanimi { kod: string; marka: string | null; model: string | null; kontrolUnitesi: string | null }
export function makineTanimlari(db: Db): Promise<MakineTanimi[]> {
  return db.sorgu<MakineTanimi>(
    `SELECT kod, NULLIF(btrim(ham->>'MARKA'), '') AS marka, NULLIF(btrim(ham->>'MODEL'), '') AS model,
       NULLIF(btrim(ham->>'KONTROLUNITE'), '') AS "kontrolUnitesi"
     FROM smartes_liste_kaydi WHERE tur = 'makine' AND var AND kod IS NOT NULL`,
  );
}

export function listeSatirlari(db: Db, tur: ListeTuru): Promise<ListeSatiri[]> {
  return db.sorgu<ListeSatiri>(
    `SELECT anahtar, smartes_id AS "smartesId", kod, ad, grup, operator_kaynakli AS "operatorKaynakli", pasif, var, ilk_gorulme AS "ilkGorulme"
     FROM smartes_liste_kaydi WHERE tur = $1 ORDER BY COALESCE(kod, ad), anahtar`,
    [tur],
  );
}

export interface ListeOkumasi {
  sonDeneme: Date;
  sonSonuc: 'tamam' | 'hata';
  sonHata: string | null;
  ilkBasarili: Date | null;
  sonBasarili: Date | null;
}

export function listeOkumasi(db: Db, tur: ListeTuru): Promise<ListeOkumasi | null> {
  return db.tek<ListeOkumasi>(
    `SELECT son_deneme AS "sonDeneme", son_sonuc AS "sonSonuc", son_hata AS "sonHata", ilk_basarili AS "ilkBasarili", son_basarili AS "sonBasarili"
     FROM smartes_liste_okuma WHERE tur = $1`,
    [tur],
  );
}

// Tek deyim: transaction dışından çağrılsa da liste, "artık yok" işareti ve okuma izi birlikte yazılır. Boş gelen liste kimseyi
// "yok" yapmaz: yanlış süzgeç ya da boş cevap bütün eşlemeleri uyarıya düşürmesin.
export async function listeYaz(db: Db, tur: ListeTuru, kayitlar: readonly ListeKaydi[], zaman: Date): Promise<void> {
  const gelen = kayitlar.map((k) => ({
    anahtar: k.anahtar, smartes_id: k.smartesId, kod: k.kod, ad: k.ad, grup: k.grup, operator_kaynakli: k.operatorKaynakli, pasif: k.pasif, ham: k.ham,
  }));
  await db.sorgu(
    `WITH gelen AS (
       SELECT * FROM jsonb_to_recordset($2::jsonb)
         AS x(anahtar text, smartes_id bigint, kod text, ad text, grup text, operator_kaynakli boolean, pasif boolean, ham jsonb)
     ), yazilan AS (
       INSERT INTO smartes_liste_kaydi (tur, anahtar, smartes_id, kod, ad, grup, operator_kaynakli, pasif, var, ham, ilk_gorulme, son_gorulme)
       SELECT $1, anahtar, smartes_id, kod, ad, grup, operator_kaynakli, pasif, true, ham, $3, $3 FROM gelen
       ON CONFLICT (tur, anahtar) DO UPDATE SET smartes_id = EXCLUDED.smartes_id, kod = EXCLUDED.kod, ad = EXCLUDED.ad, grup = EXCLUDED.grup,
         operator_kaynakli = EXCLUDED.operator_kaynakli, pasif = EXCLUDED.pasif, var = true, ham = EXCLUDED.ham, son_gorulme = EXCLUDED.son_gorulme
       RETURNING 1
     ), kalkan AS (
       UPDATE smartes_liste_kaydi SET var = false
       WHERE tur = $1 AND var AND EXISTS (SELECT 1 FROM gelen) AND anahtar NOT IN (SELECT anahtar FROM gelen)
       RETURNING 1
     )
     INSERT INTO smartes_liste_okuma (tur, son_deneme, son_sonuc, son_hata, ilk_basarili, son_basarili, okunan)
     VALUES ($1, $3, 'tamam', NULL, $3, $3, $4)
     ON CONFLICT (tur) DO UPDATE SET son_deneme = EXCLUDED.son_deneme, son_sonuc = 'tamam', son_hata = NULL,
       ilk_basarili = COALESCE(smartes_liste_okuma.ilk_basarili, EXCLUDED.ilk_basarili), son_basarili = EXCLUDED.son_basarili, okunan = EXCLUDED.okunan`,
    [tur, JSON.stringify(gelen), zaman, kayitlar.length],
  );
}

// Okunamayan liste eski haliyle kalır; yalnız iz yazılır.
export async function listeHatali(db: Db, tur: ListeTuru, zaman: Date, hata: string): Promise<void> {
  await db.sorgu(
    `INSERT INTO smartes_liste_okuma (tur, son_deneme, son_sonuc, son_hata) VALUES ($1, $2, 'hata', $3)
     ON CONFLICT (tur) DO UPDATE SET son_deneme = EXCLUDED.son_deneme, son_sonuc = 'hata', son_hata = EXCLUDED.son_hata`,
    [tur, zaman, hata],
  );
}

export type AdTuru = 'fire' | 'durus';

export interface AdEslemeSatiri {
  anahtar: string;
  ad: string;
  nedenId: number;
  sonuc: 'hatali' | 'hurda' | 'sayim-duzeltme' | null;
  surum: number;
}

const AD_ESLEME_ALANLARI = 'anahtar, ad, neden_id AS "nedenId", sonuc, surum';

export function adEslemeleri(db: Db, tur: AdTuru): Promise<AdEslemeSatiri[]> {
  return db.sorgu<AdEslemeSatiri>(`SELECT ${AD_ESLEME_ALANLARI} FROM smartes_ad_esleme WHERE tur = $1 ORDER BY anahtar`, [tur]);
}

export function adEslemeKilitle(db: Db, tur: AdTuru, anahtar: string): Promise<AdEslemeSatiri | null> {
  return db.tek<AdEslemeSatiri>(`SELECT ${AD_ESLEME_ALANLARI} FROM smartes_ad_esleme WHERE tur = $1 AND anahtar = $2 FOR UPDATE`, [tur, anahtar]);
}

export interface AdEslemeYazisi {
  tur: AdTuru;
  anahtar: string;
  ad: string;
  nedenId: number;
  sonuc: 'hatali' | 'hurda' | 'sayim-duzeltme' | null;
  kisiId: number;
}

// Eklenemediyse (o arada başkası eklemiş) 0.
export async function adEslemeEkle(db: Db, y: AdEslemeYazisi): Promise<number> {
  const r = await db.tek<{ surum: number }>(
    `INSERT INTO smartes_ad_esleme (tur, anahtar, ad, neden_id, sonuc, guncelleyen_kisi_id) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (tur, anahtar) DO NOTHING RETURNING surum`,
    [y.tur, y.anahtar, y.ad, y.nedenId, y.sonuc, y.kisiId],
  );
  return r?.surum ?? 0;
}

// Neden ve sonuç değişmediyse satıra yazılmaz, sürüm artmaz; sürüm yine denetlenir.
export async function adEslemeGuncelle(db: Db, y: AdEslemeYazisi, surum: number): Promise<number | null> {
  const r = await db.tek<{ surum: number | null }>(
    `WITH hedef AS (
       SELECT surum, neden_id, sonuc FROM smartes_ad_esleme WHERE tur = $1 AND anahtar = $2 AND surum = $7 FOR UPDATE
     ), guncel AS (
       UPDATE smartes_ad_esleme e SET ad = $3, neden_id = $4, sonuc = $5, guncelleyen_kisi_id = $6, guncelleme = now(), surum = e.surum + 1
       FROM hedef WHERE e.tur = $1 AND e.anahtar = $2 AND (hedef.neden_id <> $4 OR hedef.sonuc IS DISTINCT FROM $5) RETURNING e.surum
     )
     SELECT COALESCE((SELECT surum FROM guncel), (SELECT surum FROM hedef)) AS surum`,
    [y.tur, y.anahtar, y.ad, y.nedenId, y.sonuc, y.kisiId, surum],
  );
  return r?.surum ?? null;
}

export async function adEslemeSil(db: Db, tur: AdTuru, anahtar: string, surum: number): Promise<boolean> {
  const r = await db.sorgu('DELETE FROM smartes_ad_esleme WHERE tur = $1 AND anahtar = $2 AND surum = $3 RETURNING 1', [tur, anahtar, surum]);
  return r.length > 0;
}

export interface OkunanAd {
  ad: string;
  sayi: number;
  ilk: string | null;
}

// Okunan fire ve duruş kayıtlarının ada göre sayısı ve en eski zamanı. Kayıt adla gelir (REJECT_NAME, DOWNTIME_NAME).
export function okunanAdlar(db: Db, tur: AdTuru): Promise<OkunanAd[]> {
  const [tablo, zaman] = tur === 'fire' ? ['smartes_red', 'zaman'] : ['smartes_durus', 'baslangic'];
  return db.sorgu<OkunanAd>(
    `SELECT neden_kodu AS ad, count(*)::int AS sayi, ${zamanMetni(`min(${zaman})`)} AS ilk
     FROM ${tablo} WHERE neden_kodu IS NOT NULL GROUP BY neden_kodu ORDER BY neden_kodu`,
  );
}

// Menüdeki sayı: eşlenmiş olup SmartES listesinden çıkan ve ilk listeden sonra gelip eşlenmemiş fire ve duruş adları.
export async function degisenAdSayisi(db: Db): Promise<number> {
  const r = await db.tek<{ n: number }>(
    `SELECT count(*)::int AS n
     FROM smartes_liste_kaydi k
     JOIN smartes_liste_okuma o ON o.tur = k.tur
     LEFT JOIN smartes_ad_esleme e ON e.tur = k.tur AND e.anahtar = k.anahtar
     WHERE k.tur IN ('fire', 'durus')
       AND ((e.anahtar IS NOT NULL AND NOT k.var)
         OR (e.anahtar IS NULL AND k.var AND k.pasif IS DISTINCT FROM true AND k.ilk_gorulme > o.ilk_basarili))`,
  );
  return r?.n ?? 0;
}

/* ---------------- gelen bilgiler: fire, ambar, kalite listeleri ve ham kayıt ---------------- */

export function redSay(db: Db): Promise<number> {
  return db.tek<{ n: number }>('SELECT count(*)::int AS n FROM smartes_red').then((r) => r?.n ?? 0);
}

// Fire adı hareket satırında gelir (neden_kodu); ayrı açıklama geldiyse o gösterilir.
const FIRE_SIRALAMASI: SiralamaTanimi<Alan<FireHareketleriSorgusu>> = {
  sutunlar: {
    isEmriNo: gelenMetin('d.is_emri_no'), yer: GELEN_YER, neden: gelenMetin('COALESCE(d.neden, d.neden_kodu)'), adet: gelenSayi('d.adet'), zaman: gelenZaman('d.zaman'),
  },
  ikincil: 'd.smartes_id', varsayilan: { sutun: gelenZaman('d.zaman'), yon: 'azalan' },
};
export function redSatirlari<T>(db: Db, siralama: SiralamaIstegi<Alan<FireHareketleriSorgusu>>, d: Dilim): Promise<T[]> {
  return db.sorgu<T>(
    `SELECT smartes_id AS "smartesId", is_emri_no AS "isEmriNo", stok_no AS "stokNo", istasyon_kodu AS "istasyonKodu", makine_kodu AS "makineKodu",
       adet, COALESCE(neden, neden_kodu) AS neden, ${zamanMetni('zaman')} AS zaman
     FROM smartes_red d ORDER BY ${siralamaSql(FIRE_SIRALAMASI, siralama)} LIMIT $1 OFFSET $2`,
    [d.sinir, d.atla],
  );
}

export function ambarSay(db: Db): Promise<number> {
  return db.tek<{ n: number }>('SELECT count(*)::int AS n FROM smartes_ambar_hareketi').then((r) => r?.n ?? 0);
}

const AMBAR_SIRALAMASI: SiralamaTanimi<Alan<AmbarHareketleriSorgusu>> = {
  sutunlar: {
    isEmriNo: gelenMetin('d.is_emri_no'), stokNo: gelenMetin('d.stok_no'), ambar: gelenMetin('d.ambar_kodu'), tur: gelenMetin('d.hareket_turu'),
    miktar: gelenSayi('d.miktar'), zaman: gelenZaman('d.zaman'),
  },
  ikincil: 'd.smartes_id', varsayilan: { sutun: gelenZaman('d.zaman'), yon: 'azalan' },
};
export function ambarSatirlari<T>(db: Db, siralama: SiralamaIstegi<Alan<AmbarHareketleriSorgusu>>, d: Dilim): Promise<T[]> {
  return db.sorgu<T>(
    `SELECT smartes_id AS "smartesId", is_emri_no AS "isEmriNo", stok_no AS "stokNo", ambar_kodu AS "ambarKodu", hareket_turu AS "hareketTuru",
       miktar::float8 AS miktar, ${zamanMetni('zaman')} AS zaman
     FROM smartes_ambar_hareketi d ORDER BY ${siralamaSql(AMBAR_SIRALAMASI, siralama)} LIMIT $1 OFFSET $2`,
    [d.sinir, d.atla],
  );
}

export function kaliteSay(db: Db): Promise<number> {
  return db.tek<{ n: number }>('SELECT count(*)::int AS n FROM smartes_kalite_kontrol').then((r) => r?.n ?? 0);
}

const KALITE_SIRALAMASI: SiralamaTanimi<Alan<KaliteOlcumleriSorgusu>> = {
  sutunlar: {
    isEmriNo: gelenMetin('d.is_emri_no'), yer: GELEN_YER, olcum: gelenMetin('d.olcum_adi'), sonuc: gelenMetin('d.sonuc'), zaman: gelenZaman('d.zaman'),
  },
  ikincil: 'd.smartes_id', varsayilan: { sutun: gelenZaman('d.zaman'), yon: 'azalan' },
};
export function kaliteSatirlari<T>(db: Db, siralama: SiralamaIstegi<Alan<KaliteOlcumleriSorgusu>>, d: Dilim): Promise<T[]> {
  return db.sorgu<T>(
    `SELECT smartes_id AS "smartesId", is_emri_no AS "isEmriNo", stok_no AS "stokNo", istasyon_kodu AS "istasyonKodu", makine_kodu AS "makineKodu",
       olcum_adi AS "olcumAdi", olcum_degeri AS "olcumDegeri", sonuc, ${zamanMetni('zaman')} AS zaman
     FROM smartes_kalite_kontrol d ORDER BY ${siralamaSql(KALITE_SIRALAMASI, siralama)} LIMIT $1 OFFSET $2`,
    [d.sinir, d.atla],
  );
}

const HAM_TABLOLARI = {
  uretim: 'smartes_is_emri_durumu', durus: 'smartes_durus', alarm: 'smartes_alarm',
  fire: 'smartes_red', ambar: 'smartes_ambar_hareketi', kalite: 'smartes_kalite_kontrol',
} as const;
export type HamTuru = keyof typeof HAM_TABLOLARI;

export function hamKayit(db: Db, tur: HamTuru, smartesId: number): Promise<Record<string, unknown> | null> {
  return db.tek<{ ham: Record<string, unknown> }>(`SELECT ham FROM ${HAM_TABLOLARI[tur]} WHERE smartes_id = $1`, [smartesId]).then((r) => r?.ham ?? null);
}

export interface GelenIzi {
  kaynak: string;
  sonOkuma: string | null;
}

// Her okumanın son başarılı zamanı: akış izinde son deneme başarılıysa o, değilse en son tamamlanan pencerenin sonu; listede son başarılı okuma.
export function gelenIzleri(db: Db): Promise<GelenIzi[]> {
  return db.sorgu<GelenIzi>(
    `SELECT kaynak, ${zamanMetni('CASE WHEN son_sonuc = \'tamam\' THEN son_deneme ELSE son_bitis END')} AS "sonOkuma" FROM smartes_okuma
     UNION ALL
     SELECT akis, ${zamanMetni('CASE WHEN son_sonuc = \'tamam\' THEN son_deneme ELSE son_bitis END')} FROM smartes_akis_izi WHERE akis <> 'tanim'
     UNION ALL
     SELECT 'liste:' || tur, ${zamanMetni('son_basarili')} FROM smartes_liste_okuma
     UNION ALL
     SELECT 'hesap:' || tur, ${zamanMetni('son_basarili')} FROM smartes_hesap_okuma`,
  );
}

export interface ListeSayisi {
  tur: ListeTuru;
  n: number;
}

export function listeSayilari(db: Db): Promise<ListeSayisi[]> {
  return db.sorgu<ListeSayisi>('SELECT tur, count(*)::int AS n FROM smartes_liste_kaydi WHERE var GROUP BY tur');
}

/* ---------------- SmartES'in kendi hesapları: OEE raporu ve parça çevrim süresi ---------------- */

export function hesapOkumasi(db: Db, tur: HesapTuru): Promise<{ sonDeneme: Date } | null> {
  return db.tek<{ sonDeneme: Date }>('SELECT son_deneme AS "sonDeneme" FROM smartes_hesap_okuma WHERE tur = $1', [tur]);
}

const HESAP_IZI = `INSERT INTO smartes_hesap_okuma (tur, son_deneme, son_sonuc, son_hata, son_basarili, okunan) VALUES ($1, $3, 'tamam', NULL, $3, $4)
     ON CONFLICT (tur) DO UPDATE SET son_deneme = EXCLUDED.son_deneme, son_sonuc = 'tamam', son_hata = NULL, son_basarili = EXCLUDED.son_basarili,
       okunan = EXCLUDED.okunan`;

// Tek deyim: transaction dışından çağrılsa da satırlar ve okuma izi birlikte yazılır.
export async function oeeYaz(db: Db, kayitlar: readonly OeeKaydi[], zaman: Date): Promise<void> {
  const gelen = kayitlar.map((k) => ({
    vardiya_tarihi: k.vardiyaTarihi, vardiya: k.vardiya, makine_kodu: k.makineKodu, kullanilabilirlik: k.kullanilabilirlik, performans: k.performans,
    kalite: k.kalite, oee: k.oee, ham: k.ham,
  }));
  await db.sorgu(
    `WITH yazilan AS (
       INSERT INTO smartes_oee (vardiya_tarihi, vardiya, makine_kodu, kullanilabilirlik, performans, kalite, oee, ham, ilk_okuma, son_okuma)
       SELECT vardiya_tarihi, vardiya, makine_kodu, kullanilabilirlik, performans, kalite, oee, ham, $3, $3 FROM jsonb_to_recordset($2::jsonb)
         AS x(vardiya_tarihi date, vardiya int, makine_kodu text, kullanilabilirlik numeric, performans numeric, kalite numeric, oee numeric, ham jsonb)
       ON CONFLICT (vardiya_tarihi, vardiya, makine_kodu) DO UPDATE SET kullanilabilirlik = EXCLUDED.kullanilabilirlik, performans = EXCLUDED.performans,
         kalite = EXCLUDED.kalite, oee = EXCLUDED.oee, ham = EXCLUDED.ham, son_okuma = EXCLUDED.son_okuma
       RETURNING 1
     )
     ${HESAP_IZI}`,
    ['oee', JSON.stringify(gelen), zaman, kayitlar.length],
  );
}

export async function cevrimYaz(db: Db, kayitlar: readonly CevrimKaydi[], zaman: Date): Promise<void> {
  const gelen = kayitlar.map((k) => ({
    anahtar: k.anahtar, stok_no: k.stokNo, operasyon_kodu: k.operasyonKodu, makine_kodu: k.makineKodu, istasyon_kodu: k.istasyonKodu,
    cevrim_metni: k.cevrimMetni, yukleme_metni: k.yuklemeMetni, parca_sayisi: k.parcaSayisi, gun_sayisi: k.gunSayisi, ham: k.ham,
  }));
  await db.sorgu(
    `WITH yazilan AS (
       INSERT INTO smartes_cevrim_suresi (anahtar, stok_no, operasyon_kodu, makine_kodu, istasyon_kodu, cevrim_metni, yukleme_metni, parca_sayisi,
         gun_sayisi, ham, ilk_okuma, son_okuma)
       SELECT anahtar, stok_no, operasyon_kodu, makine_kodu, istasyon_kodu, cevrim_metni, yukleme_metni, parca_sayisi, gun_sayisi, ham, $3, $3
       FROM jsonb_to_recordset($2::jsonb) AS x(anahtar text, stok_no text, operasyon_kodu text, makine_kodu text, istasyon_kodu text, cevrim_metni text,
         yukleme_metni text, parca_sayisi int, gun_sayisi int, ham jsonb)
       ON CONFLICT (anahtar) DO UPDATE SET cevrim_metni = EXCLUDED.cevrim_metni, yukleme_metni = EXCLUDED.yukleme_metni,
         parca_sayisi = EXCLUDED.parca_sayisi, gun_sayisi = EXCLUDED.gun_sayisi, ham = EXCLUDED.ham, son_okuma = EXCLUDED.son_okuma
       RETURNING 1
     )
     ${HESAP_IZI}`,
    ['cevrim', JSON.stringify(gelen), zaman, kayitlar.length],
  );
}

export async function hesapHatali(db: Db, tur: HesapTuru, zaman: Date, hata: string): Promise<void> {
  await db.sorgu(
    `INSERT INTO smartes_hesap_okuma (tur, son_deneme, son_sonuc, son_hata) VALUES ($1, $2, 'hata', $3)
     ON CONFLICT (tur) DO UPDATE SET son_deneme = EXCLUDED.son_deneme, son_sonuc = 'hata', son_hata = EXCLUDED.son_hata`,
    [tur, zaman, hata],
  );
}

export interface OeeSatiri {
  vardiyaTarihi: string;
  vardiya: number;
  makineKodu: string;
  kullanilabilirlik: number | null;
  performans: number | null;
  kalite: number | null;
  oee: number | null;
}

export function oeeSatirlari(db: Db, ilkGun: string, sinir: number): Promise<OeeSatiri[]> {
  return db.sorgu<OeeSatiri>(
    `SELECT vardiya_tarihi::text AS "vardiyaTarihi", vardiya, makine_kodu AS "makineKodu", kullanilabilirlik::float8 AS kullanilabilirlik,
       performans::float8 AS performans, kalite::float8 AS kalite, oee::float8 AS oee
     FROM smartes_oee WHERE vardiya_tarihi >= $1::date ORDER BY vardiya_tarihi DESC, vardiya DESC, makine_kodu LIMIT $2`,
    [ilkGun, sinir],
  );
}

export interface CevrimSatiri {
  stokNo: string | null;
  operasyonKodu: string | null;
  makineKodu: string | null;
  cevrimMetni: string | null;
  parcaSayisi: number | null;
  gunSayisi: number | null;
}

export function cevrimSatirlari(db: Db, sinir: number): Promise<CevrimSatiri[]> {
  return db.sorgu<CevrimSatiri>(
    `SELECT stok_no AS "stokNo", operasyon_kodu AS "operasyonKodu", makine_kodu AS "makineKodu", cevrim_metni AS "cevrimMetni",
       parca_sayisi AS "parcaSayisi", gun_sayisi AS "gunSayisi"
     FROM smartes_cevrim_suresi ORDER BY stok_no NULLS LAST, operasyon_kodu NULLS LAST, makine_kodu NULLS LAST, anahtar LIMIT $1`,
    [sinir],
  );
}

export async function hesapSayilari(db: Db): Promise<{ oee: number; cevrim: number }> {
  const r = await db.tek<{ oee: number; cevrim: number }>(
    'SELECT (SELECT count(*) FROM smartes_oee)::int AS oee, (SELECT count(*) FROM smartes_cevrim_suresi)::int AS cevrim');
  if (r === null) throw new Error('Sayılar okunamadı.');
  return r;
}

/* ---------------- Adet onayı (3173 b, 3193 a) ---------------- */

export interface OnayToplamSatiri { tur: 'saglam' | 'red'; toplam: number; satir: number }

// Satırın kuyruğa girmiş bütün adetleri (reddedilen dahil): fark bunun üstünden hesaplanır.
export function onayToplamlari(db: Db, smartesId: number): Promise<OnayToplamSatiri[]> {
  return db.sorgu<OnayToplamSatiri>(
    `SELECT tur, sum(adet)::int AS toplam, count(*)::int AS satir FROM smartes_adet_onayi WHERE smartes_id = $1 GROUP BY tur`,
    [smartesId],
  );
}

// 4851 D4: farkın üretilmiş olabileceği aralığın başı ve o aralıkta tezgâhta çalışmış terminal işi.
export interface TerminalIzi { pencereBas: Date | null; terminalIsEmriId: number | null }

// Adedin bundan önce okunduğu an (bilinmiyorsa son farkın okunduğu an); okunan adet kuyruğa alınırken yenisi yazılır.
export async function adetOkumasiYaz(db: Db, smartesId: number, zaman: Date): Promise<Date | null> {
  const r = await db.tek<{ onceki: Date | null }>(
    `UPDATE smartes_is_emri_durumu d SET adet_okuma = $2 FROM (SELECT smartes_id, coalesce(adet_okuma, (SELECT max(o.olusma) FROM smartes_adet_onayi o WHERE o.smartes_id = $1)) AS onceki
                                                                  FROM smartes_is_emri_durumu WHERE smartes_id = $1 FOR UPDATE) e
      WHERE d.smartes_id = e.smartes_id RETURNING e.onceki`, [smartesId, zaman]);
  return r?.onceki ?? null;
}

export async function sonSaglamFarkAni(db: Db, smartesId: number): Promise<Date | null> {
  return (await db.tek<{ an: Date | null }>("SELECT max(olusma) AS an FROM smartes_adet_onayi WHERE smartes_id = $1 AND tur = 'saglam'", [smartesId]))?.an ?? null;
}

// Aynı SmartES kaydının terminal işiyle çakışıp kararı bekleyen ya da yazılmamış son adedi: sonradan azalan adet onun düzeltmesi olabilir.
export async function terminaleBirakilan(db: Db, k: { smartesId: number | null; redId: number | null }, oncekiKimlik: number | null = null): Promise<number | null> {
  const r = await db.tek<{ id: number }>(
    `SELECT terminal_is_emri_id AS id FROM smartes_adet_onayi
      WHERE (smartes_id = $1 OR red_id = $2) AND ($3::bigint IS NULL OR id < $3) AND terminal_is_emri_id IS NOT NULL AND durum IN ('bekliyor', 'hata', 'reddedildi')
      ORDER BY id DESC LIMIT 1`, [k.smartesId, k.redId, oncekiKimlik]);
  return r?.id ?? null;
}

export type DogrudanBekleme = 'kisi-eslenmedi' | 'fire-eslenmedi' | 'eksi-fark' | 'terminal-isi' | 'bag-oncesi';

// 4277: doğrudan kipte doğan satır kendiliğinden yazılır (dogrudan); onay kipinde doğan satır yalnız kişi kararıyla kapanır.
export async function onaySatiriEkle(
  db: Db,
  y: { smartesId: number; tur: 'saglam' | 'red'; adet: number; duzeltme: boolean; zaman: Date; dogrudan?: boolean; bekleme?: DogrudanBekleme | null; kullanici?: CozulenKullanici; terminal?: TerminalIzi },
): Promise<void> {
  await db.sorgu(
    `INSERT INTO smartes_adet_onayi (smartes_id, tur, adet, duzeltme, olusma, dogrudan, bekleme, smartes_kullanici, smartes_kullanici_adi, pencere_bas, terminal_is_emri_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [y.smartesId, y.tur, y.adet, y.duzeltme, y.zaman, y.dogrudan ?? false, y.bekleme ?? null, y.kullanici?.kod ?? null, y.kullanici?.ad ?? null,
      y.terminal?.pencereBas ?? null, y.terminal?.terminalIsEmriId ?? null],
  );
}

// SmartES iş emri no'su giden kutusunda tekil değildir: yalnız tek CORE iş emrine çıkan no eşleşmiş sayılır, birden çoğu eşleşmemiş
// gibi görünür ve onaylanamaz (yanlış emre sayım ve stok yazılmasın).
// 4531 D3c: SmartES'ten alınan satırın no'su aynadaki bağıyla SmartES emrinin adımına çıkar (yalnız alınmış satır; CORE'un gönderdiği
// satır giden kutusundan çözülür). Aynı no birden çok alınmış satırdaysa operasyon koduyla daraltılır. İki yoldan da adım çıkarsa
// eşleşme belirsizdir: yazılmaz.
// 4622: aynadaki operasyon "KOD - Ad" (OPERATION_INFORMATION), okunan satırda yalnız kod (OPERATION_CODE); iki taraf koda indirilir.
// kurallar.ts bilgiKodu ile aynı sonuç (smartes-emri-sayimi.test.ts ikisini aynı örneklerle sınar).
export const operasyonKoduSql = (x: string): string => `btrim(split_part(coalesce(${x}, ''), ' - ', 1))`;
// 5099: elle eşlenen kaydın numarası SmartES'te operasyonlar arasında yinelenebilir: numarayla birlikte operasyonu da tutmalıdır. Aynı numara ve
// operasyonla ikinci kayıt varsa hangisi olduğu bilinmez, eşleşmez. Operasyonu okunmayan (fire) satır yalnız numara tek kayıttaysa eşleşir.
const IKINCI_KAYIT = (operasyon: string) => `SELECT 1 FROM smartes_is_emri y WHERE y.smartes_no = x.smartes_is_emri_no AND NOT y.silindi AND y.smartes_id <> x.smartes_id
                       AND (${operasyon} = '' OR ${operasyonKoduSql('y.operasyon')} = ${operasyonKoduSql('x.operasyon')})`;
export const gidenKosulu = (no: string, operasyon: string): string => `x.smartes_is_emri_no = ${no} AND (x.smartes_id IS NULL
                       OR (${operasyonKoduSql(operasyon)} IN ('', ${operasyonKoduSql('x.operasyon')}) AND NOT EXISTS (${IKINCI_KAYIT(operasyonKoduSql(operasyon))})))`;
const adimKaynaklari = (no: string, operasyon: string) => `SELECT x.is_emri_id AS id FROM smartes_giden x WHERE ${gidenKosulu(no, operasyon)}
                    UNION ALL
                    SELECT a.adim_id FROM smartes_is_emri a WHERE a.adim_id IS NOT NULL AND a.smartes_no = ${no}
                       AND (${operasyonKoduSql('a.operasyon')} = ${operasyonKoduSql(operasyon)}
                            OR (SELECT count(*) FROM smartes_is_emri a2 WHERE a2.adim_id IS NOT NULL AND a2.smartes_no = ${no}) = 1)`;
export const TEK_GIDEN = `LEFT JOIN LATERAL (SELECT CASE WHEN count(*) = 1 THEN min(k.id) END AS is_emri_id
                    FROM (${adimKaynaklari('d.is_emri_no', 'd.operasyon_kodu')}) k) g ON true`;

// 4851: tezgâhın, kullanım açıldıktan sonra okunmuş satırları; kendi: satır tezgâhı tutan adımın (no ve operasyondan, TEK_GIDEN).
// Bütün tezgâhlar tek sorguda; sira: istenen tezgâhın dizideki yeri.
export function tezgahSatirlari(
  db: Db, istenen: readonly { isEmriId: number; makineKodu: string; enEski: Date }[],
): Promise<(TezgahSatiri & { sira: number; smartesId: number; isEmriNo: string; operasyonKodu: string | null })[]> {
  return db.sorgu(
    `SELECT i.sira::int AS sira, d.smartes_id::float8 AS "smartesId", coalesce(g.is_emri_id = i.is_emri_id, false) AS kendi, d.is_emri_no AS "isEmriNo", d.operasyon_kodu AS "operasyonKodu", d.baslangic, d.bitis, coalesce(d.bitti, false) AS bitti, d.son_okuma AS "sonOkuma",
            (SELECT max(h.an) FROM smartes_hareket h WHERE h.smartes_id = d.smartes_id AND h.tur IN ('baslat', 'devam')) AS "sonHareket"
       FROM unnest($1::int[], $2::text[], $3::timestamptz[]) WITH ORDINALITY AS i (is_emri_id, makine_kodu, en_eski, sira)
       JOIN smartes_is_emri_durumu d ON d.makine_kodu = i.makine_kodu AND d.son_okuma >= i.en_eski ${TEK_GIDEN}
      WHERE d.is_emri_no IS NOT NULL AND d.baslangic IS NOT NULL ORDER BY i.sira, d.baslangic`,
    [istenen.map((x) => x.isEmriId), istenen.map((x) => x.makineKodu), istenen.map((x) => x.enEski)],
  );
}

// Anahtarın son açılış anı; kapalıyken boştur. Yalnız ayar değişince yazılır.
export async function aktarimAcilisiYaz(db: Db, acik: boolean): Promise<void> {
  await db.sorgu('UPDATE smartes_sayim_aktarimi SET acilis = CASE WHEN $1 THEN now() END', [acik]);
}

export async function aktarimAcilisiOku(db: Db): Promise<Date | null> {
  const r = await db.tek<{ acilis: Date | null }>('SELECT acilis FROM smartes_sayim_aktarimi');
  return r?.acilis ?? null;
}

// Aktarım sırası: SmartES satırını saklayan, kuyruğa alan ya da CORE'a yazan her işlem başka satır kilidi almadan önce bunu alır; bu
// işlemler birbirini bekler. aktarimAcilisiYaz de aynı satırı kilitler: ayar değişikliği süren yazımın bitmesini bekler, yarısında açılış değişmez.
export async function aktarimSirasiAl(db: Db): Promise<void> {
  await db.sorgu('SELECT 1 FROM smartes_sayim_aktarimi FOR NO KEY UPDATE');
}

// 5099: verilen andan sonra yeniden okunmuş durum ve red satırları.
export async function sonraOkunanlar(db: Db, durum: readonly number[], red: readonly number[], an: Date): Promise<{ durum: Set<number>; red: Set<number> }> {
  const oku = async (tablo: 'smartes_is_emri_durumu' | 'smartes_red', idler: readonly number[]) =>
    new Set((await db.sorgu<{ id: number }>(`SELECT smartes_id::float8 AS id FROM ${tablo} WHERE smartes_id = ANY($1::bigint[]) AND son_okuma > $2`, [idler, an])).map((x) => x.id));
  return { durum: await oku('smartes_is_emri_durumu', durum), red: await oku('smartes_red', red) };
}

// 5099: verilen andan sonra sayım farkı yazılmış kayıtlar; durum satırı smartes_id, red satırı red_id ile bağlıdır.
export type SayimKaynagiSutunu = 'smartes_id' | 'red_id';
export async function sonraSayilanlar(db: Db, sutun: SayimKaynagiSutunu, smartesIdleri: readonly number[], an: Date): Promise<Set<number>> {
  if (smartesIdleri.length === 0) return new Set();
  const r = await db.sorgu<{ id: number }>(`SELECT DISTINCT ${sutun}::float8 AS id FROM smartes_adet_onayi WHERE ${sutun} = ANY($1::bigint[]) AND olusma > $2`, [smartesIdleri, an]);
  return new Set(r.map((x) => x.id));
}

export const baglantiyiYokla = async (db: Db): Promise<void> => { await db.sorgu('SELECT 1'); };

// Adımların SmartES'te en erken çalışmış olabileceği an: gönderildikleri an; elle eşlenende kaydın tarihi ya da okunmuş ilk çalışması.
export async function ilkGonderimAni(db: Db, isEmriIdleri: readonly number[]): Promise<Date | null> {
  return (await db.tek<{ an: Date | null }>(
    `SELECT min(CASE WHEN g.smartes_id IS NULL THEN g.olusma
                     ELSE least(g.bag_zamani, g.smartes_tarihi, (SELECT min(d.baslangic) FROM smartes_is_emri_durumu d WHERE d.is_emri_no = g.smartes_is_emri_no)) END) AS an
       FROM smartes_giden g WHERE g.is_emri_id = ANY($1::int[])`, [isEmriIdleri]))?.an ?? null;
}

// 5099: adımların bugüne dek CORE'a yazılmış SmartES adedi (sağlam ve hatalı birlikte, düzeltme işaretiyle).
export async function yazilanAdet(db: Db, isEmriIdleri: readonly number[]): Promise<number> {
  const r = await db.tek<{ adet: number }>(
    `SELECT coalesce(sum(CASE WHEN x.tur = 'sayim-duzeltme' THEN -x.adet ELSE x.adet END), 0)::float8 AS adet FROM (${ONAY_SECIMI} WHERE o.durum = 'yazildi' AND ${adimKosulu('$1')}) x`, [isEmriIdleri]);
  return r?.adet ?? 0;
}

// 4874: aktarımı daha önce başlamış satırlar (kuyruğa girmiş adedi ya da hareketi olanlar).
export async function aktarimIziOlanlar(db: Db, smartesIdleri: readonly number[]): Promise<Set<number>> {
  if (smartesIdleri.length === 0) return new Set();
  const r = await db.sorgu<{ id: number }>(
    `SELECT x.id::float8 AS id FROM unnest($1::bigint[]) AS x (id)
      WHERE EXISTS (SELECT 1 FROM smartes_hareket h WHERE h.smartes_id = x.id) OR EXISTS (SELECT 1 FROM smartes_adet_onayi o WHERE o.smartes_id = x.id)`, [smartesIdleri]);
  return new Set(r.map((x) => x.id));
}

// Red kaydının anında o iş emrinin (ve makinenin) çalışan satırı: andan önce başlayanların en yenisi.
export function andakiIsSatiri(db: Db, isEmriNo: string, makineKodu: string | null, an: Date): Promise<{ smartesId: number; baslangic: Date } | null> {
  return db.tek<{ smartesId: number; baslangic: Date }>(
    `SELECT smartes_id::float8 AS "smartesId", baslangic FROM smartes_is_emri_durumu
      WHERE is_emri_no = $1 AND ($2::text IS NULL OR makine_kodu = $2) AND baslangic <= $3 ORDER BY baslangic DESC, smartes_id DESC LIMIT 1`, [isEmriNo, makineKodu, an]);
}

// 4619: bağlı bütün ayna satırları alınmış ve tabanı senkron açılışındaki değerle yazılmış adımlar. Tabanı yazılmamış adım (ör. başlamış
// adıma elle bağ) bağdan önce CORE'da sayılmıştır: orada bugünkü sınır kalır.
export async function tabaniAcilistaAdimlar(db: Db, isEmriIdleri: readonly number[]): Promise<Set<number>> {
  if (isEmriIdleri.length === 0) return new Set();
  const r = await db.sorgu<{ id: number }>(
    `SELECT adim_id AS id FROM smartes_is_emri WHERE adim_id = ANY($1::int[])
      GROUP BY adim_id HAVING bool_and(durum = 'alindi' AND taban_yazilan IS NOT NULL AND taban_yazilan = taban_uretilen)`, [isEmriIdleri]);
  return new Set(r.map((x) => x.id));
}

// 4894: başlangıcı bilinen, enEski'den sonra okunmuş ya da bitmiş satırlar, CORE iş emriyle (no ve operasyondan tek karşılığı varsa).
export interface SurenIsAdayi {
  smartesId: number; isEmriNo: string; isEmriId: number | null; istasyonKodu: string | null; makineKodu: string | null;
  baslangic: Date; bitis: Date | null; bitti: boolean; sonOkuma: Date; saglam: number | null; red: number | null;
}
export function surenIsAdaylari(db: Db, enEski: Date): Promise<SurenIsAdayi[]> {
  return db.sorgu<SurenIsAdayi>(
    `SELECT d.smartes_id::float8 AS "smartesId", d.is_emri_no AS "isEmriNo", g.is_emri_id AS "isEmriId", d.istasyon_kodu AS "istasyonKodu", d.makine_kodu AS "makineKodu",
            d.baslangic, d.bitis, coalesce(d.bitti, false) AS bitti, d.son_okuma AS "sonOkuma", d.saglam, d.red
       FROM smartes_is_emri_durumu d ${TEK_GIDEN}
      WHERE d.is_emri_no IS NOT NULL AND d.baslangic IS NOT NULL AND coalesce(d.bitis, d.son_okuma) >= $1
      ORDER BY d.baslangic DESC, d.smartes_id DESC`,
    [enEski],
  );
}

// Okunan satırın CORE iş emri: no tek iş emrine çıkıyorsa o, değilse null (onay listesindeki eşleşmeyle aynı kural).
export async function tekGidenIsEmri(db: Db, isEmriNo: string | null, operasyonKodu: string | null = null): Promise<number | null> {
  if (isEmriNo === null) return null;
  const r = await db.tek<{ id: number | null }>(
    `SELECT CASE WHEN count(*) = 1 THEN min(k.id) END AS id FROM (${adimKaynaklari('$1', '$2::text')}) k`, [isEmriNo, operasyonKodu]);
  return r?.id ?? null;
}

export type OnayTuru = 'saglam' | 'red' | 'hurda' | 'sayim-duzeltme' | 'hatali';

export type OnayDurumu = 'bekliyor' | 'onaylandi' | 'reddedildi' | 'yazildi' | 'hata' | 'kapandi';

export interface KilitliOnaySatiri {
  id: number;
  tur: OnayTuru;
  adet: number;
  durum: OnayDurumu;
  isEmriId: number | null;
  makineKodu: string | null;
  baslangic: Date | null;
  redId: number | null;
  fireAdi: string | null;
}

// Onay satırının kaynağı: sağlam satırı iş emri durumundan, hurda satırı SmartES red kaydından (3760). İkisi aynı sütun adlarıyla okunur.
// Fire adı red kaydında REJECT_NAME'dir (neden_kodu); Eşlemeler > Fire bu adla eşler (okunanAdlar).
export const ONAY_KAYNAGI = `LEFT JOIN smartes_is_emri_durumu d0 ON d0.smartes_id = o.smartes_id
     LEFT JOIN smartes_red r ON r.smartes_id = o.red_id
     CROSS JOIN LATERAL (SELECT coalesce(d0.is_emri_no, r.is_emri_no) AS is_emri_no, coalesce(d0.makine_kodu, r.makine_kodu) AS makine_kodu,
       coalesce(d0.istasyon_kodu, r.istasyon_kodu) AS istasyon_kodu, d0.operasyon_kodu, d0.saglam, d0.makine_saglam, coalesce(d0.baslangic, r.zaman) AS baslangic,
       coalesce(r.neden, r.neden_kodu) AS fire_adi) d`;

// Onay ve red aynı satırı iki kez işlemesin diye satır kilitlenir. SmartES iş emri no'su giden kutusundaki karşılığıyla CORE iş emrine bağlanır.
export function onaySatiriKilitle(db: Db, id: number): Promise<KilitliOnaySatiri | null> {
  return db.tek<KilitliOnaySatiri>(
    `SELECT o.id::int AS id, o.tur, o.adet, o.durum, g.is_emri_id AS "isEmriId", d.makine_kodu AS "makineKodu", d.baslangic,
            o.red_id AS "redId", d.fire_adi AS "fireAdi"
       FROM smartes_adet_onayi o
       ${ONAY_KAYNAGI}
       ${TEK_GIDEN}
      WHERE o.id = $1
      FOR UPDATE OF o`,
    [id],
  );
}

export async function redOnayToplami(db: Db, redId: number): Promise<{ toplam: number; satir: number }> {
  const r = await db.tek<{ toplam: number; satir: number }>(
    'SELECT coalesce(sum(adet), 0)::int AS toplam, count(*)::int AS satir FROM smartes_adet_onayi WHERE red_id = $1', [redId]);
  return r ?? { toplam: 0, satir: 0 };
}

export async function redOnaySatiriEkle(
  db: Db,
  y: { redId: number; tur: 'hurda' | 'hatali' | 'sayim-duzeltme'; adet: number; duzeltme: boolean; zaman: Date; dogrudan?: boolean; bekleme?: DogrudanBekleme | null; terminal?: TerminalIzi },
): Promise<void> {
  await db.sorgu('INSERT INTO smartes_adet_onayi (red_id, tur, adet, duzeltme, olusma, dogrudan, bekleme, pencere_bas, terminal_is_emri_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)',
    [y.redId, y.tur, y.adet, y.duzeltme, y.zaman, y.dogrudan ?? false, y.bekleme ?? null, y.terminal?.pencereBas ?? null, y.terminal?.terminalIsEmriId ?? null]);
}

export async function onayKarariYaz(
  db: Db, id: number, k: { durum: 'onaylandi' | 'reddedildi'; kisiId: number; zaman: string; redNedeni: string | null; tur?: OnayTuru },
): Promise<boolean> {
  const r = await db.tek<{ id: number }>(
    `UPDATE smartes_adet_onayi SET durum = $2, karar_veren_kisi_id = $3, karar_zamani = $4::timestamptz, red_nedeni = $5, tur = coalesce($6, tur)
           , bekleme = NULL, hata = NULL
      WHERE id = $1 AND durum IN ('bekliyor', 'hata') RETURNING id::int AS id`,
    [id, k.durum, k.kisiId, k.zaman, k.redNedeni, k.tur ?? null],
  );
  return r !== null;
}

/* ---------------- Doğrudan sayım (4277) ---------------- */

export const DOGRUDAN_ACIK = "o.dogrudan AND o.durum IN ('bekliyor', 'hata')";

// Yazılacak satırlar: SmartES satırı (iş emri durumu ya da red kaydı) başına yalnız en eski açık fark (sonraki farklar ondan önce yazılmaz).
// Hiç denenmemişler ve yeniden denenecekler ayrı sınırla okunur (Risk k4); 24 saatten eski kalıcı hata saatte bir denenir. yeniden: bekleme
// süresi yok sayılır. 4676: kullanıcı alanı okunamadan bekleyen eski satır (adı da yok) saatlik beklemeye girmez, ilk turda denenir.
// Terminal işiyle çakışan fark kişi kararı bekler ve sonrakileri tutmaz (4851); eşlemeden önceki adet de (5099). Sayaç sıfırlanması (eksi-fark) kendiliğinden denenmez; kişi ya da fire eşlemesi bekleyen satır eşleme gelene dek bekler.
export interface DogrudanKaynaklari { smartesIdleri: readonly number[]; redIdleri: readonly number[] }

export function dogrudanAdaylari(
  db: Db, o: { zaman: Date; yeniden: boolean; yeniSinir: number; tekrarSinir: number; kaynaklar?: DogrudanKaynaklari },
): Promise<{ id: number }[]> {
  const ortak = `FROM smartes_adet_onayi o
      WHERE ${DOGRUDAN_ACIK} AND (o.bekleme IS NULL OR o.bekleme IN ('kisi-eslenmedi', 'fire-eslenmedi'))
        AND ($5::bigint[] IS NULL OR o.smartes_id = ANY($5::bigint[]) OR o.red_id = ANY($6::bigint[]))
        AND NOT EXISTS (SELECT 1 FROM smartes_adet_onayi x WHERE x.dogrudan AND x.durum IN ('bekliyor', 'hata') AND x.id < o.id AND coalesce(x.bekleme, '') NOT IN ('terminal-isi', 'bag-oncesi')
                          AND (x.smartes_id = o.smartes_id OR x.red_id = o.red_id))`;
  return db.sorgu<{ id: number }>(
    `(SELECT o.id::int AS id ${ortak} AND o.deneme_sayisi = 0 ORDER BY o.id LIMIT $3)
     UNION ALL
     (SELECT o.id::int AS id ${ortak} AND o.deneme_sayisi > 0
        AND ($2 OR (o.bekleme = 'kisi-eslenmedi' AND o.smartes_kullanici_adi IS NULL) OR o.olusma > $1::timestamptz - interval '24 hours' OR o.deneme_zamani <= $1::timestamptz - interval '1 hour')
      ORDER BY o.deneme_zamani, o.id LIMIT $4)`,
    [o.zaman, o.yeniden, o.yeniSinir, o.tekrarSinir, o.kaynaklar?.smartesIdleri ?? null, o.kaynaklar?.redIdleri ?? null],
  );
}

// 4676: verilen durum satırları ve onlarla aynı iş emri no'sunda bekleyen fire (red) kayıtları.
export async function dogrudanKaynaklari(db: Db, smartesIdleri: readonly number[]): Promise<DogrudanKaynaklari> {
  const r = await db.sorgu<{ redId: number }>(
    `SELECT DISTINCT o.red_id::float8 AS "redId" FROM smartes_adet_onayi o JOIN smartes_red r ON r.smartes_id = o.red_id
       JOIN smartes_is_emri_durumu d ON d.is_emri_no = r.is_emri_no
      WHERE d.smartes_id = ANY($1::bigint[]) AND ${DOGRUDAN_ACIK}`, [smartesIdleri]);
  const ayniIs = await db.sorgu<{ id: number }>(
    `SELECT DISTINCT d.smartes_id::float8 AS id FROM smartes_is_emri_durumu b JOIN smartes_is_emri_durumu d ON d.is_emri_no = b.is_emri_no
       JOIN smartes_adet_onayi o ON o.smartes_id = d.smartes_id
      WHERE b.smartes_id = ANY($1::bigint[]) AND ${DOGRUDAN_ACIK}`, [smartesIdleri]);
  return { smartesIdleri: ayniIs.map((x) => x.id), redIdleri: r.map((x) => x.redId) };
}

export interface DogrudanSatir {
  id: number;
  smartesId: number | null;
  redId: number | null;
  tur: OnayTuru;
  fireAdi: string | null;
  adet: number;
  durum: OnayDurumu;
  dogrudan: boolean;
  bekleme: DogrudanBekleme | null;
  isEmriId: number | null;
  makineKodu: string | null;
  baslangic: Date | null;
  bitis: Date | null;
  olusma: Date;
  pencereBas: Date | null;
  smartesKullanici: string | null;
  smartesKullaniciAdi: string | null;
  // İş emri durumu satırının şimdiki hali: kullanıcı kodu çözülemeden bekleyen satır buradan yeniden yorumlanır (red satırında null).
  ham: Record<string, unknown> | null;
  isEmriNo: string | null;
}

// Tur, "Yeniden dene" ve eşleme tetiği aynı satırı aynı anda yazmasın: kilitli satır atlanır, kilit altında durum yeniden okunur (Risk k2).
export function dogrudanKilitle(db: Db, id: number): Promise<DogrudanSatir | null> {
  return db.tek<DogrudanSatir>(
    `SELECT o.id::int AS id, o.smartes_id::float8 AS "smartesId", o.adet, o.durum, o.dogrudan, o.bekleme, g.is_emri_id AS "isEmriId",
            d.makine_kodu AS "makineKodu", d.baslangic, d0.bitis, o.olusma, o.smartes_kullanici AS "smartesKullanici",
            coalesce(o.pencere_bas, (SELECT max(p.olusma) FROM smartes_adet_onayi p WHERE p.smartes_id = o.smartes_id AND p.id < o.id), d.baslangic) AS "pencereBas",
            o.smartes_kullanici_adi AS "smartesKullaniciAdi", d0.ham,
            o.red_id::float8 AS "redId", o.tur, d.fire_adi AS "fireAdi", d.is_emri_no AS "isEmriNo"
       FROM smartes_adet_onayi o
       ${ONAY_KAYNAGI}
       ${TEK_GIDEN}
      WHERE o.id = $1
      FOR UPDATE OF o SKIP LOCKED`,
    [id],
  );
}

// Fire satırında kişi, red kaydının kişisi yoktur: kullanıcı aynı iş emri no'su (ve makinesi) için en son okunan iş emri durumu satırındandır.
export interface FireKisiKaynagi { smartesId: number }

export type DogrudanSonuc = (
  // yedek: eşli kişi bulunamadı, ayardaki kişiyle yazıldı (4676).
  | { durum: 'yazildi'; kisiId: number; yedek: boolean; elleGiris: boolean; kaynakAni: Date; tur?: OnayTuru }
  | { durum: 'hata'; hata: string }
  | { durum: 'bekliyor'; bekleme: Exclude<DogrudanBekleme, 'terminal-isi' | 'bag-oncesi'> }
  | { durum: 'bekliyor'; bekleme: 'terminal-isi'; terminalIsEmriId: number }
) & { kisiKaynagi?: FireKisiKaynagi | null; kullanici?: CozulenKullanici | null };

export async function dogrudanSonucYaz(db: Db, id: number, zaman: Date, r: DogrudanSonuc): Promise<void> {
  await db.sorgu(
    `UPDATE smartes_adet_onayi
        SET durum = $3, bekleme = $4, hata = $5, karar_veren_kisi_id = $6, karar_zamani = CASE WHEN $3 = 'yazildi' THEN $2::timestamptz END,
            kaynak_ani = coalesce($7, kaynak_ani), deneme_zamani = $2, deneme_sayisi = deneme_sayisi + 1, tur = coalesce($8, tur),
            kisi_kaynagi = coalesce($9, kisi_kaynagi), yedek_kisi = $10, elle_giris = $14, terminal_is_emri_id = coalesce($15, terminal_is_emri_id),
            smartes_kullanici = CASE WHEN $11 THEN $12 ELSE smartes_kullanici END, smartes_kullanici_adi = CASE WHEN $11 THEN $13 ELSE smartes_kullanici_adi END
      WHERE id = $1 AND dogrudan AND durum IN ('bekliyor', 'hata')`,
    [id, zaman, r.durum, r.durum === 'bekliyor' ? r.bekleme : null, r.durum === 'hata' ? r.hata : null,
      r.durum === 'yazildi' ? r.kisiId : null, r.durum === 'yazildi' ? r.kaynakAni : null, r.durum === 'yazildi' ? (r.tur ?? null) : null,
      r.kisiKaynagi?.smartesId ?? null, r.durum === 'yazildi' && r.yedek, r.kullanici != null, r.kullanici?.kod ?? null, r.kullanici?.ad ?? null,
      r.durum === 'yazildi' && r.elleGiris, r.durum === 'bekliyor' && r.bekleme === 'terminal-isi' ? r.terminalIsEmriId : null],
  );
}

// Ham satır döner; kullanıcı alanını okuyucu kuralı (isEmriDurumuOku) çıkarır.
export function fireKisiSatiri(db: Db, isEmriNo: string, makineKodu: string | null): Promise<{ smartesId: number; ham: Record<string, unknown> } | null> {
  return db.tek<{ smartesId: number; ham: Record<string, unknown> }>(
    `SELECT smartes_id::float8 AS "smartesId", ham FROM smartes_is_emri_durumu
      WHERE is_emri_no = $1 AND ($2::text IS NULL OR makine_kodu = $2)
      ORDER BY son_okuma DESC, smartes_id DESC LIMIT 1`,
    [isEmriNo, makineKodu],
  );
}

// "bitir" hareketi, aynı SmartES satırının yazılmamış doğrudan farkı varken yazılmaz: adım kapanınca sayım bir daha yazılamazdı (Risk k3).
export async function yazilmamisDogrudanVar(db: Db, smartesId: number): Promise<boolean> {
  const r = await db.tek<{ var: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM smartes_adet_onayi o WHERE o.smartes_id = $1 AND ${DOGRUDAN_ACIK}) AS var`, [smartesId]);
  return r?.var ?? false;
}

// "Onay bekliyor" sayfasında duran satır: menü ve Geçiş sayısı aynı koşulu okur.
const sayfadaDuran = (kip: 'dogrudan' | 'onayla'): string => `(${gorunumKosulu('bekliyor', kip)} OR ${gorunumKosulu('yazilamayan', kip)})`;

// Menü sayısı: kişi kararı bekleyenler ile yazılamayanlar (4761). Onayla kipinde iki koşul örtüşür; satır bir kez sayılır.
export async function menuOnaySayisi(db: Db, kip: 'dogrudan' | 'onayla'): Promise<number> {
  const r = await db.tek<{ n: number }>(
    `SELECT count(*)::int AS n FROM smartes_adet_onayi o WHERE ${sayfadaDuran(kip)}`);
  return r?.n ?? 0;
}

export interface OnayListeSatiri {
  id: number;
  smartesId: number;
  tur: OnayTuru;
  adet: number;
  duzeltme: boolean;
  durum: OnayDurumu;
  dogrudan: boolean;
  bekleme: DogrudanBekleme | null;
  hata: string | null;
  olusma: string;
  isEmriNo: string | null;
  isEmriId: number | null;
  terminalIsEmriId: number | null;
  smartesSaglam: number | null;
  makineSaglam: number | null;
  istasyonKodu: string | null;
  makineKodu: string | null;
  baslangic: string | null;
  kararVerenKisiId: number | null;
  kararZamani: string | null;
  redNedeni: string | null;
  fireAdi: string | null;
  smartesKullanici: string | null;
}

// Bekleyen fire satırının türü onayın yazacağı türdür: fire adının şimdiki eşlemesi (eşlenmemişse "hurda"). Aynı ada birden çok
// eşleme (id ve ad anahtarı) varsa anahtarı en büyük olan geçerlidir; servisteki ada göre harita da öyle çözer.
const ONAY_SECIMI = `SELECT o.id::int AS id, coalesce(o.smartes_id, o.red_id) AS "smartesId",
       CASE WHEN o.red_id IS NOT NULL AND o.durum = 'bekliyor' THEN coalesce(fe.sonuc, 'hurda') ELSE o.tur END AS tur, o.adet, o.duzeltme, o.durum, o.dogrudan, o.bekleme, o.hata, ${zamanMetni('o.olusma')} AS olusma,
       d.is_emri_no AS "isEmriNo", g.is_emri_id AS "isEmriId", o.terminal_is_emri_id AS "terminalIsEmriId", d.saglam AS "smartesSaglam", d.makine_saglam AS "makineSaglam", d.istasyon_kodu AS "istasyonKodu", d.makine_kodu AS "makineKodu",
       ${zamanMetni('d.baslangic')} AS baslangic, o.karar_veren_kisi_id AS "kararVerenKisiId", ${zamanMetni('o.karar_zamani')} AS "kararZamani",
       o.red_nedeni AS "redNedeni", d.fire_adi AS "fireAdi", coalesce(o.smartes_kullanici_adi, o.smartes_kullanici) AS "smartesKullanici"
     FROM smartes_adet_onayi o
     ${ONAY_KAYNAGI}
     LEFT JOIN LATERAL (SELECT e.sonuc FROM smartes_ad_esleme e WHERE e.tur = 'fire' AND e.ad = d.fire_adi ORDER BY e.anahtar DESC LIMIT 1) fe ON true
     ${TEK_GIDEN}`;

export type OnayGorunumu = 'bekliyor' | 'karar' | 'yazilamayan' | 'cakisan';

// 4277: Onay bekliyor kişi kararı isteyenlerdir. Onayla kipinde bütün açık satırlar; doğrudan kipte onay kipinde doğmuş eski satırlar,
// fire eşlemesi, sayaç sıfırlanması ve terminal işi kararı bekleyenler. Yazılamayan: doğrudan satırın CORE reddi ya da kişi eşlemesi. Karar: kişi kararları
// (kendiliğinden yazılan satır Üretim akışındadır). Cakisan: beklerken elle sayım girilmiş, son 30 günde yazılan satırlar (4676).
function gorunumKosulu(g: OnayGorunumu, kip: 'dogrudan' | 'onayla'): string {
  if (g === 'karar') return "o.durum IN ('onaylandi', 'reddedildi')";
  if (g === 'cakisan') return 'o.elle_giris AND o.karar_zamani >= $1';
  if (g === 'yazilamayan') return "o.dogrudan AND (o.durum = 'hata' OR o.bekleme = 'kisi-eslenmedi')";
  return kip === 'onayla' ? "o.durum IN ('bekliyor', 'hata')"
    : "o.durum = 'bekliyor' AND (NOT o.dogrudan OR o.bekleme IN ('fire-eslenmedi', 'eksi-fark', 'terminal-isi', 'bag-oncesi'))";
}

// isEmriIdleri verilirse yalnız o adımların satırları (4761: bir emre süzülmüş liste); null süzgeç yok demektir.
const adimKosulu = (parametre: string): string => `(${parametre}::int[] IS NULL OR g.is_emri_id = ANY(${parametre}::int[]))`;

export async function onaySay(
  db: Db, g: OnayGorunumu, kip: 'dogrudan' | 'onayla', cakisanSiniri = new Date(0), isEmriIdleri: readonly number[] | null = null,
): Promise<number> {
  const r = await db.tek<{ n: number }>(
    `SELECT count(*)::int AS n FROM smartes_adet_onayi o ${isEmriIdleri === null ? '' : `${ONAY_KAYNAGI} ${TEK_GIDEN}`}
      WHERE $1::timestamptz IS NOT NULL AND ${gorunumKosulu(g, kip)} ${isEmriIdleri === null ? '' : `AND ${adimKosulu('$2')}`}`,
    isEmriIdleri === null ? [cakisanSiniri] : [cakisanSiniri, isEmriIdleri]);
  return r?.n ?? 0;
}

// Bekleyen ve yazılamayan en eskiden, karar verilmiş ve çakışan en yeniden.
export function onaySatirlari(
  db: Db, g: OnayGorunumu, kip: 'dogrudan' | 'onayla', cakisanSiniri: Date, d: Dilim, isEmriIdleri: readonly number[] | null = null,
): Promise<OnayListeSatiri[]> {
  return db.sorgu<OnayListeSatiri>(
    `${ONAY_SECIMI} WHERE $1::timestamptz IS NOT NULL AND ${gorunumKosulu(g, kip)} AND ${adimKosulu('$4')}
      ORDER BY ${g === 'karar' || g === 'cakisan' ? 'o.karar_zamani DESC, o.id DESC' : 'o.id'} LIMIT $2 OFFSET $3`,
    [cakisanSiniri, d.sinir, d.atla, isEmriIdleri],
  );
}

// 4761: adımların yazılamayan sayımları, "Yazılamayan sayımlar" listesiyle aynı koşul ve türle. null: CORE adımı bilinen bütün satırlar.
// Emri okuyan herkes görür: kullanıcının yalnız SmartES kodu verilir, adı verilmez.
export type YazilamayanSatir = Pick<OnayListeSatiri, 'tur' | 'adet' | 'bekleme' | 'hata' | 'olusma'> & { isEmriId: number; kullaniciKodu: string | null };
export function yazilamayanSayimlar(db: Db, isEmriIdleri: readonly number[] | null): Promise<YazilamayanSatir[]> {
  return db.sorgu<YazilamayanSatir>(
    `SELECT x."isEmriId", x.tur, x.adet, x.bekleme, x.hata, x.olusma, k.smartes_kullanici AS "kullaniciKodu"
       FROM (${ONAY_SECIMI} WHERE ${gorunumKosulu('yazilamayan', 'dogrudan')} AND g.is_emri_id IS NOT NULL AND ${adimKosulu('$1')}) x
       JOIN smartes_adet_onayi k ON k.id = x.id
      ORDER BY x.id`, [isEmriIdleri]);
}

// 4770: adımların CORE'a yazılmamış bütün satırları (yazılamayan ve bekleyen); ayrım `yazilamayanSayimlar` ile, kişi kararı
// bekleyenler doğrudan kipin "Onay bekliyor" görünümüyle aynı koşuldur.
export type AcikSayimSatiri = Omit<YazilamayanSatir, 'olusma'> & { dogrudan: boolean; yazilamayan: boolean; karar: boolean };
export async function acikSayimlar(db: Db, isEmriIdleri: readonly number[]): Promise<AcikSayimSatiri[]> {
  if (isEmriIdleri.length === 0) return [];
  return db.sorgu<AcikSayimSatiri>(
    `SELECT x."isEmriId", x.tur, x.adet, x.bekleme, x.hata, o.smartes_kullanici AS "kullaniciKodu", x.dogrudan, (${gorunumKosulu('yazilamayan', 'dogrudan')}) AS yazilamayan,
            (${gorunumKosulu('bekliyor', 'dogrudan')}) AS karar
       FROM (${ONAY_SECIMI} WHERE o.durum IN ('bekliyor', 'hata') AND ${adimKosulu('$1')}) x
       JOIN smartes_adet_onayi o ON o.id = x.id
      ORDER BY x.id`, [[...isEmriIdleri]]);
}

// 4761: yazılamayan sayımı olan emirlerin bildirim durumu. İlk görülen an korunur.
export async function takilanEmirleriYaz(db: Db, emirIdleri: readonly number[], zaman: Date): Promise<void> {
  if (emirIdleri.length === 0) return;
  await db.sorgu(
    `INSERT INTO smartes_yazilamayan_bildirimi (uretim_emri_id, goruldu) SELECT id, $2 FROM unnest($1::int[]) id ORDER BY id
     ON CONFLICT (uretim_emri_id) DO NOTHING`, [emirIdleri, zaman]);
}

// Bildirme hakkını tek tur kazanır: üst üste binen ikinci tur satır kilidinden sonra bildirildi'yi dolu görür (Risk K1).
export async function takilanEmriBildirildiYap(db: Db, emirId: number, sinir: Date, zaman: Date): Promise<boolean> {
  return await db.tek(
    `UPDATE smartes_yazilamayan_bildirimi SET bildirildi = $3 WHERE uretim_emri_id = $1 AND bildirildi IS NULL AND goruldu <= $2
     RETURNING uretim_emri_id`, [emirId, sinir, zaman]) !== null;
}

export async function duzelenEmirler(db: Db, takilanlar: readonly number[]): Promise<number[]> {
  return (await db.sorgu<{ id: number }>(
    'SELECT uretim_emri_id AS id FROM smartes_yazilamayan_bildirimi WHERE NOT (uretim_emri_id = ANY($1::int[])) ORDER BY uretim_emri_id', [takilanlar])).map((x) => x.id);
}

// Bildirilmiş emrin satırı silindiyse true: kapatılacak bildirim vardır.
export async function takilanEmriSil(db: Db, emirId: number): Promise<boolean> {
  const r = await db.tek<{ bildirildi: boolean }>(
    'DELETE FROM smartes_yazilamayan_bildirimi WHERE uretim_emri_id = $1 RETURNING bildirildi IS NOT NULL AS bildirildi', [emirId]);
  return r?.bildirildi === true;
}

/* ---------------- 3445: yönetim sayfası, akış günlüğü ---------------- */

export interface GunlukKaydi { akis: string; yon: 'okuma' | 'yazma' | 'istek' | 'baglanti'; sonuc: 'tamam' | 'hata'; sayi: number | null; ileti: string | null }
export interface GunlukSatiri extends GunlukKaydi { id: number; zaman: string }

export async function gunlukYaz(db: Db, k: GunlukKaydi, zaman: Date): Promise<void> {
  await db.sorgu('INSERT INTO smartes_akis_gunlugu (zaman, akis, yon, sonuc, sayi, ileti) VALUES ($1, $2, $3, $4, $5, $6)', [zaman, k.akis, k.yon, k.sonuc, k.sayi, k.ileti]);
}

export async function gunlukTemizle(db: Db, sinir: Date): Promise<void> {
  await db.sorgu('DELETE FROM smartes_akis_gunlugu WHERE zaman < $1', [sinir]);
}

export function gunlukOku(db: Db, o: { akis: string | null; yalnizHata: boolean; once: number | null; sinir: number }): Promise<GunlukSatiri[]> {
  return db.sorgu<GunlukSatiri>(
    `SELECT id::float8 AS id, ${zamanMetni('zaman')} AS zaman, akis, yon, sonuc, sayi, ileti
       FROM smartes_akis_gunlugu
      WHERE ($1::text IS NULL OR akis = $1) AND (NOT $2 OR sonuc = 'hata') AND ($3::bigint IS NULL OR id < $3)
      ORDER BY id DESC LIMIT $4`,
    [o.akis, o.yalnizHata, o.once, o.sinir],
  );
}

// Her akışın son günlük satırı (ekrandaki "son sonuç").
export function gunlukSonlari(db: Db): Promise<GunlukSatiri[]> {
  return db.sorgu<GunlukSatiri>(
    `SELECT DISTINCT ON (akis) id::float8 AS id, ${zamanMetni('zaman')} AS zaman, akis, yon, sonuc, sayi, ileti
       FROM smartes_akis_gunlugu WHERE zaman >= $1 ORDER BY akis, zaman DESC, id DESC`,
    [new Date(Date.now() - 30 * 24 * 3_600_000)],
  );
}

export async function gunlukHataSayisi(db: Db, bas: Date): Promise<number> {
  return (await db.tek<{ n: number }>("SELECT count(*)::int AS n FROM smartes_akis_gunlugu WHERE sonuc = 'hata' AND zaman >= $1", [bas]))?.n ?? 0;
}

/* ---------------- hareket aktarımı (3760) ---------------- */

// 4623 B (Risk k2): aynı makinede aynı iş emri ve operasyon için bu satırla zamanca çakışan, başlangıcı daha yeni başka satır var mı
// (bu satır açık ya da yenisi başladığında bitmemiş). Hareketi olmayan eski satır bir daha hareket üretmez (yenisi bitse de); tek çalışma
// açılır. Ardışık iki çalışma (ilki yenisinden önce bitmiş) çakışmaz, ikisi de yazılır.
export async function dahaYeniSatirVar(
  db: Db, k: { smartesId: number; isEmriNo: string | null; operasyonKodu: string | null; makineKodu: string | null; baslangic: Date | null; bitis: Date | null },
): Promise<boolean> {
  if (k.isEmriNo === null || k.makineKodu === null || k.baslangic === null) return false;
  const r = await db.tek<{ var: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM smartes_is_emri_durumu d WHERE d.smartes_id <> $1 AND d.is_emri_no = $2 AND d.makine_kodu = $3
       AND ${operasyonKoduSql('d.operasyon_kodu')} = ${operasyonKoduSql('$4::text')} AND d.baslangic > $5
       AND ($6::timestamptz IS NULL OR d.baslangic < $6)) AS var`,
    [k.smartesId, k.isEmriNo, k.makineKodu, k.operasyonKodu, k.baslangic, k.bitis],
  );
  return r?.var === true;
}

// 4915: biten adımı açan hazırlığın üretim olayı yoktur (duraklama yazılır); bekleyen adımın hazırlığı olayını taşır.
export async function hazirligiAdimiActiMi(db: Db, smartesId: number): Promise<boolean> {
  return (await db.tek("SELECT 1 FROM smartes_hareket WHERE smartes_id = $1 AND tur = 'ayar' AND durum = 'yazildi' AND olay_id IS NULL", [smartesId])) !== null;
}

// 4915: adımın süren çalışmasını SmartES mi bitirdi: hareketi yazılmış her satırın bitişi de yazılmıştır. Kişi bitirdiyse o an çalışan satırın
// bitişi yazılamamış kalır. Yalnız hazırlığı yazılmış satır adımı çalıştırmamıştır, sayılmaz; adımı hazırlığıyla kendisi açan sayılır (olayı
// taşımayan eski hazırlık, adımın ilk bitişinden önceyse açmış olamaz).
export async function smartesinBitirdikleri(db: Db, isEmriIdleri: readonly number[]): Promise<Set<number>> {
  if (isEmriIdleri.length === 0) return new Set();
  return new Set((await db.sorgu<{ id: number }>(
    `WITH satir AS (
       SELECT is_emri_id AS id, bool_or(tur = 'bitir') AS bitti, bool_and(tur = 'ayar') AS hazirlik, bool_or(olay_id IS NOT NULL) AS olayli, min(yazilma) AS ilk,
              min(yazilma) FILTER (WHERE tur = 'bitir') AS bitis
         FROM smartes_hareket WHERE is_emri_id = ANY($1::int[]) AND durum = 'yazildi' GROUP BY is_emri_id, smartes_id)
     SELECT x.id FROM satir x WHERE NOT (x.hazirlik AND (x.olayli OR x.ilk < (SELECT min(b.bitis) FROM satir b WHERE b.id = x.id)))
      GROUP BY x.id HAVING bool_and(x.bitti)`, [[...isEmriIdleri]])).map((x) => x.id));
}

// 4623 B (Risk k4): taze okunmuş, SmartES'te bitmemiş ve hiç hareketi CORE'a yazılmamış satırlar (kişi eşlemesi bekleyen gibi).
export function yazilmamisAcikSatirlar(db: Db, enEski: Date): Promise<{ smartesId: number; isEmriNo: string; operasyonKodu: string | null; makineKodu: string | null; baslangic: Date | null }[]> {
  return db.sorgu(
    `SELECT d.smartes_id::float8 AS "smartesId", d.is_emri_no AS "isEmriNo", d.operasyon_kodu AS "operasyonKodu", d.makine_kodu AS "makineKodu", d.baslangic
       FROM smartes_is_emri_durumu d
      WHERE d.is_emri_no IS NOT NULL AND d.bitis IS NULL AND d.bitti IS NOT TRUE AND d.son_okuma >= $1
        AND NOT EXISTS (SELECT 1 FROM smartes_hareket h WHERE h.smartes_id = d.smartes_id AND h.durum = 'yazildi')
      ORDER BY d.smartes_id`,
    [enEski],
  );
}

// 4623 B3: SmartES'te bitmemiş satırlar (terminal şeridi); kişi eşlemesi bekleyen hareketi varsa işaretli. Pencere: son okuma enEski'den yeni.
export function acikSatirlar(db: Db, enEski: Date): Promise<{ smartesId: number; ham: TabloSatiri; sonOkuma: Date; kisiBekliyor: boolean }[]> {
  return db.sorgu(
    `SELECT d.smartes_id::float8 AS "smartesId", d.ham, d.son_okuma AS "sonOkuma",
            EXISTS (SELECT 1 FROM smartes_hareket h WHERE h.smartes_id = d.smartes_id AND h.durum = 'kisi-bekliyor') AS "kisiBekliyor"
       FROM smartes_is_emri_durumu d
      WHERE d.is_emri_no IS NOT NULL AND d.bitis IS NULL AND d.bitti IS NOT TRUE AND d.son_okuma >= $1
      ORDER BY d.smartes_id`,
    [enEski],
  );
}

// 4623 B4b: SmartES'te bitmemiş, taze okunmuş ve no'su CORE'da hiçbir emre çıkmayan (giden kutusunda ve aynada yok) satırlar, en yeni başlayan önce.
export function emirsizAcikSatirlar(db: Db, enEski: Date): Promise<{ isEmriNo: string; makineKodu: string | null; baslangic: Date | null }[]> {
  return db.sorgu(
    `SELECT d.is_emri_no AS "isEmriNo", d.makine_kodu AS "makineKodu", d.baslangic
       FROM smartes_is_emri_durumu d
      WHERE d.is_emri_no IS NOT NULL AND d.bitis IS NULL AND d.bitti IS NOT TRUE AND d.son_okuma >= $1
        AND NOT EXISTS (SELECT 1 FROM smartes_giden x WHERE x.smartes_is_emri_no = d.is_emri_no)
        AND NOT EXISTS (SELECT 1 FROM smartes_is_emri a WHERE a.smartes_no = d.is_emri_no)
      ORDER BY d.baslangic DESC NULLS LAST, d.smartes_id DESC`,
    [enEski],
  );
}

// 4851 D6: tezgâhta SmartES'in şimdi gösterdiği iş (taze okunmuş, bitmemiş, en son başlayan) ve CORE adımı.
export function tezgahinSmartesIsi(db: Db, makineKodu: string, enEski: Date): Promise<{ isEmriNo: string; isEmriId: number | null; baslangic: Date | null } | null> {
  return db.tek(
    `SELECT d.is_emri_no AS "isEmriNo", g.is_emri_id AS "isEmriId", d.baslangic FROM smartes_is_emri_durumu d ${TEK_GIDEN}
      WHERE d.makine_kodu = $1 AND d.is_emri_no IS NOT NULL AND d.bitis IS NULL AND d.bitti IS NOT TRUE AND d.son_okuma >= $2
      ORDER BY d.baslangic DESC NULLS LAST, d.smartes_id DESC LIMIT 1`, [makineKodu, enEski]);
}

export function hareketIzi(db: Db, smartesId: number): Promise<HareketIzi[]> {
  return db.sorgu<HareketIzi>(
    'SELECT sira, tur, an, aktivite_adi AS "aktiviteAdi" FROM smartes_hareket WHERE smartes_id = $1 ORDER BY sira', [smartesId]);
}

// Satır kilidi (iş emri durumu satırı) altında çağrılır: aynı satırın iki okuması aynı sırayı yazamaz.
export async function hareketleriEkle(
  db: Db, smartesId: number, ilkSira: number, h: readonly YeniHareket[], g: { aktivite: number | null; kullanici: CozulenKullanici; zaman: Date },
): Promise<void> {
  let sira = ilkSira;
  for (const x of h) {
    const inceleme = x.tur === 'zaman-degisti';
    await db.sorgu(
      `INSERT INTO smartes_hareket (smartes_id, sira, tur, an, aktivite, aktivite_adi, smartes_kullanici, smartes_kullanici_adi, durum, olusma)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [smartesId, sira++, x.tur, x.an, g.aktivite, x.aktiviteAdi, g.kullanici.kod, g.kullanici.ad, inceleme ? 'inceleme' : 'bekliyor', g.zaman],
    );
  }
}

export interface BekleyenHareket {
  smartesId: number;
  sira: number;
  durum: 'bekliyor' | 'kisi-bekliyor' | 'hata';
  hata: string | null;
  tur: 'ayar' | 'baslat' | 'duraklat' | 'devam' | 'durdur' | 'bitir';
  an: Date;
  aktiviteAdi: string | null;
  smartesKullanici: string | null;
  smartesKullaniciAdi: string | null;
  // İş emri durumu satırının şimdiki hali (bkz. DogrudanSatir.ham).
  ham: Record<string, unknown>;
  isEmriNo: string | null;
  operasyonKodu: string | null;
  makineKodu: string | null;
  baslangic: Date | null;
  sonOkuma: Date;
  adimId: number | null;
  // Son reddedildiği andaki emir izi (4851 D7).
  denemeIzi: string | null;
}

// Satır başına yalnız sıradaki ilk bekleyen hareket: önceki yazılmadan sonraki yazılmaz. "hata"daki satır bekler (yeniden deneme ayrı).
export function siradakiHareketler(db: Db, smartesId?: number): Promise<BekleyenHareket[]> {
  return db.sorgu<BekleyenHareket>(
    `SELECT h.smartes_id AS "smartesId", h.sira, h.durum, h.tur, h.an, h.aktivite_adi AS "aktiviteAdi", h.deneme_izi AS "denemeIzi", h.hata, g.is_emri_id AS "adimId", d.son_okuma AS "sonOkuma",
            h.smartes_kullanici AS "smartesKullanici", h.smartes_kullanici_adi AS "smartesKullaniciAdi", d.ham, d.is_emri_no AS "isEmriNo", d.operasyon_kodu AS "operasyonKodu", d.makine_kodu AS "makineKodu", d.baslangic
       FROM (SELECT DISTINCT ON (x.smartes_id) x.* FROM smartes_hareket x
              WHERE x.durum IN ('bekliyor', 'kisi-bekliyor', 'hata') AND ($1::bigint IS NULL OR x.smartes_id = $1)
              ORDER BY x.smartes_id, x.sira) h
       JOIN smartes_is_emri_durumu d USING (smartes_id) ${TEK_GIDEN}
      ORDER BY h.smartes_id`,
    [smartesId ?? null],
  );
}

export async function hareketKilitle(db: Db, smartesId: number, sira: number): Promise<{ durum: string } | null> {
  return db.tek<{ durum: string }>('SELECT durum FROM smartes_hareket WHERE smartes_id = $1 AND sira = $2 FOR UPDATE', [smartesId, sira]);
}

export async function denemeIziYaz(db: Db, smartesId: number, sira: number, iz: string): Promise<void> {
  await db.sorgu('UPDATE smartes_hareket SET deneme_izi = $3 WHERE smartes_id = $1 AND sira = $2', [smartesId, sira, iz]);
}

export async function hareketDurumuYaz(
  db: Db, smartesId: number, sira: number,
  d: { durum: 'kisi-bekliyor' }
    | { durum: 'yazildi'; kisiId: number; yedek: boolean; isEmriId: number; durusNedeniId: number | null; eslenmemis: boolean; zaman: Date; olayId: number | null }
    | { durum: 'hata'; hata: string },
  kullanici: CozulenKullanici,
): Promise<void> {
  const k = [kullanici.kod, kullanici.ad];
  if (d.durum === 'yazildi') {
    await db.sorgu(
      `UPDATE smartes_hareket SET durum = 'yazildi', kisi_id = $3, durus_nedeni_id = $4, durus_eslenmemis = $5, yazilma = $6, hata = NULL, olay_id = $7,
              yedek_kisi = $8, smartes_kullanici = $9, smartes_kullanici_adi = $10, is_emri_id = $11
        WHERE smartes_id = $1 AND sira = $2`,
      [smartesId, sira, d.kisiId, d.durusNedeniId, d.eslenmemis, d.zaman, d.olayId, d.yedek, ...k, d.isEmriId],
    );
  } else if (d.durum === 'hata') {
    await db.sorgu(`UPDATE smartes_hareket SET durum = 'hata', hata = $3, smartes_kullanici = $4, smartes_kullanici_adi = $5
                     WHERE smartes_id = $1 AND sira = $2 AND durum NOT IN ('yazildi', 'kapandi')`, [smartesId, sira, d.hata, ...k]);
  } else {
    await db.sorgu(`UPDATE smartes_hareket SET durum = 'kisi-bekliyor', hata = NULL, smartes_kullanici = $3, smartes_kullanici_adi = $4
                     WHERE smartes_id = $1 AND sira = $2 AND durum NOT IN ('yazildi', 'kapandi')`, [smartesId, sira, ...k]);
  }
}

export interface HareketSayaci { durum: string; adet: number }
export function hareketSayaclari(db: Db): Promise<HareketSayaci[]> {
  return db.sorgu<HareketSayaci>('SELECT durum, count(*)::int AS adet FROM smartes_hareket GROUP BY durum ORDER BY durum');
}

// Düzeltilen hareketlerin CORE duruş olayları döner (olayı bilinmeyen eski hareket yalnız izde düzelir).
export async function eslenmemisDuruslariDuzelt(db: Db, ad: string, nedenId: number): Promise<number[]> {
  const r = await db.sorgu<{ olayId: number | null }>(
    `UPDATE smartes_hareket SET durus_nedeni_id = $2, durus_eslenmemis = false WHERE durus_eslenmemis AND aktivite_adi = $1 AND durum = 'yazildi'
     RETURNING olay_id AS "olayId"`,
    [ad, nedenId]);
  return r.flatMap((x) => (x.olayId === null ? [] : [x.olayId]));
}

/* ---------------- Geçiş izlemesi (3760) ---------------- */

export interface MakineIzlemesi {
  makineKodu: string;
  sonHareketZamani: Date | null; sonHareketTuru: string | null;
  sonDurusZamani: Date | null; sonDurusAdi: string | null;
  kisiBekleyen: number; hataliHareket: number;
  sonSayimZamani: Date | null; sonSayimAdedi: number | null;
  sonHurdaZamani: Date | null; sonHurdaAdedi: number | null;
  // bekleyenOnay: yazılmamış bütün adetler; listedeOnay: "Onay bekliyor" sayfasında duranlar (menü sayısıyla aynı koşul).
  bekleyenOnay: number; listedeOnay: number;
}

// SmartES makine kodu başına son yazılan hareket, duruş, onaylanan ya da doğrudan yazılan sayım ve hurda, yazılmamış adet ve hareket sayıları.
export function makineIzlemeleri(db: Db, kip: 'dogrudan' | 'onayla'): Promise<MakineIzlemesi[]> {
  return db.sorgu<MakineIzlemesi>(
    `WITH h AS (
       SELECT d.makine_kodu, h.tur, h.durum, h.yazilma, h.aktivite_adi FROM smartes_hareket h JOIN smartes_is_emri_durumu d USING (smartes_id)
        WHERE d.makine_kodu IS NOT NULL),
     o AS (
       SELECT d.makine_kodu, o.tur, o.adet, o.durum, o.karar_zamani, ${sayfadaDuran(kip)} AS listede FROM smartes_adet_onayi o ${ONAY_KAYNAGI} WHERE d.makine_kodu IS NOT NULL),
     kodlar AS (SELECT makine_kodu FROM h UNION SELECT makine_kodu FROM o)
     SELECT k.makine_kodu AS "makineKodu",
       sh.yazilma AS "sonHareketZamani", sh.tur AS "sonHareketTuru", sd.yazilma AS "sonDurusZamani", sd.aktivite_adi AS "sonDurusAdi",
       (SELECT count(*)::int FROM h WHERE h.makine_kodu = k.makine_kodu AND h.durum = 'kisi-bekliyor') AS "kisiBekleyen",
       (SELECT count(*)::int FROM h WHERE h.makine_kodu = k.makine_kodu AND h.durum = 'hata') AS "hataliHareket",
       ss.karar_zamani AS "sonSayimZamani", ss.adet AS "sonSayimAdedi", su.karar_zamani AS "sonHurdaZamani", su.adet AS "sonHurdaAdedi",
       (SELECT count(*)::int FROM o WHERE o.makine_kodu = k.makine_kodu AND o.durum IN ('bekliyor', 'hata')) AS "bekleyenOnay",
       (SELECT count(*)::int FROM o WHERE o.makine_kodu = k.makine_kodu AND o.listede) AS "listedeOnay"
     FROM kodlar k
     LEFT JOIN LATERAL (SELECT yazilma, tur FROM h WHERE h.makine_kodu = k.makine_kodu AND h.durum = 'yazildi' ORDER BY yazilma DESC LIMIT 1) sh ON true
     LEFT JOIN LATERAL (SELECT yazilma, aktivite_adi FROM h WHERE h.makine_kodu = k.makine_kodu AND h.durum = 'yazildi' AND h.tur = 'durdur'
                         ORDER BY yazilma DESC LIMIT 1) sd ON true
     LEFT JOIN LATERAL (SELECT karar_zamani, adet FROM o WHERE o.makine_kodu = k.makine_kodu AND o.durum IN ('onaylandi', 'yazildi') AND o.tur = 'saglam'
                         ORDER BY karar_zamani DESC LIMIT 1) ss ON true
     LEFT JOIN LATERAL (SELECT karar_zamani, adet FROM o WHERE o.makine_kodu = k.makine_kodu AND o.durum IN ('onaylandi', 'yazildi') AND o.tur <> 'saglam'
                         ORDER BY karar_zamani DESC LIMIT 1) su ON true`,
  );
}

export interface GecisOzeti {
  bekleyenSaglam: number; bekleyenHurda: number; bekleyenDuzeltme: number; bekleyenHatali: number;
  eslenmemisDurus: number; eslenmemisFire: number; eslenmemisKullanici: number; kisiBekleyenHareket: number;
}
export async function gecisOzeti(db: Db, kip: 'dogrudan' | 'onayla'): Promise<GecisOzeti> {
  const r = await db.tek<GecisOzeti>(
    `SELECT
       (SELECT count(*)::int FROM smartes_adet_onayi o WHERE ${sayfadaDuran(kip)} AND o.tur = 'saglam') AS "bekleyenSaglam",
       (SELECT count(*)::int FROM smartes_adet_onayi o WHERE ${sayfadaDuran(kip)} AND o.tur IN ('hurda', 'red')) AS "bekleyenHurda",
       (SELECT count(*)::int FROM smartes_adet_onayi o WHERE ${sayfadaDuran(kip)} AND o.tur = 'sayim-duzeltme') AS "bekleyenDuzeltme",
       (SELECT count(*)::int FROM smartes_adet_onayi o WHERE ${sayfadaDuran(kip)} AND o.tur = 'hatali') AS "bekleyenHatali",
       (SELECT count(DISTINCT aktivite_adi)::int FROM smartes_hareket WHERE durus_eslenmemis) AS "eslenmemisDurus",
       (SELECT count(DISTINCT r.neden)::int FROM smartes_adet_onayi o JOIN smartes_red r ON r.smartes_id = o.red_id
         WHERE o.durum = 'bekliyor' AND r.neden IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM smartes_ad_esleme e WHERE e.tur = 'fire' AND e.ad = r.neden)) AS "eslenmemisFire",
       (SELECT count(DISTINCT coalesce(smartes_kullanici_adi, smartes_kullanici))::int FROM smartes_hareket WHERE durum = 'kisi-bekliyor') AS "eslenmemisKullanici",
       (SELECT count(*)::int FROM smartes_hareket WHERE durum = 'kisi-bekliyor') AS "kisiBekleyenHareket"`,
  );
  return r!;
}

/* ---------------- 4531 D2: iş emri aynası ---------------- */

export function aynaOkumaDurumu(db: Db): Promise<AynaOkumaDurumu> {
  return db.tek<AynaOkumaDurumu>(
    `SELECT tam_imlec AS "tamImlec", tam_baslangic AS "tamBaslangic", bos_sayfa AS "bosSayfa", son_tam AS "sonTam", son_pencere AS "sonPencere", acilis_ani AS "acilisAni"
       FROM smartes_is_emri_okuma WHERE tek`,
  ).then((d) => d ?? { tamImlec: null, tamBaslangic: null, bosSayfa: 0, sonTam: null, sonPencere: null, acilisAni: null });
}

export async function aynaOkumaYaz(db: Db, d: Omit<AynaOkumaDurumu, 'acilisAni'> & { acilisYaz: Date | null; sonHata: string | null }): Promise<void> {
  await db.sorgu(
    `INSERT INTO smartes_is_emri_okuma (tek, tam_imlec, tam_baslangic, bos_sayfa, son_tam, son_pencere, acilis_ani, son_hata)
     VALUES (true, $1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (tek) DO UPDATE SET tam_imlec = EXCLUDED.tam_imlec, tam_baslangic = EXCLUDED.tam_baslangic, bos_sayfa = EXCLUDED.bos_sayfa,
       son_tam = EXCLUDED.son_tam, son_pencere = EXCLUDED.son_pencere, acilis_ani = coalesce(smartes_is_emri_okuma.acilis_ani, EXCLUDED.acilis_ani),
       son_hata = EXCLUDED.son_hata`,
    [d.tamImlec, d.tamBaslangic, d.bosSayfa, d.sonTam, d.sonPencere, d.acilisYaz, d.sonHata],
  );
}

// 4599: "Aynayı baştan oku": süren ya da son tam okuma unutulur; sıradaki tur bugünden geriye tam okumaya başlar (pencere ve açılış anı kalır).
export async function aynaTamOkumayiSifirla(db: Db): Promise<void> {
  await db.sorgu(
    `INSERT INTO smartes_is_emri_okuma (tek, tam_imlec, tam_baslangic, bos_sayfa, son_tam) VALUES (true, NULL, NULL, 0, NULL)
     ON CONFLICT (tek) DO UPDATE SET tam_imlec = NULL, tam_baslangic = NULL, bos_sayfa = 0, son_tam = NULL`,
  );
}

export async function aynaHatasiYaz(db: Db, hata: string): Promise<void> {
  await db.sorgu(
    `INSERT INTO smartes_is_emri_okuma (tek, son_hata) VALUES (true, $1) ON CONFLICT (tek) DO UPDATE SET son_hata = EXCLUDED.son_hata`, [hata]);
}

// SmartES kaydının CORE adımı: elle eşlenen kaydın kimliği, giden kutusundaki numara ya da ErpID'deki adım kimliği. Aynı numara birden çok adımdaysa
// operasyonu tutan adım, yoksa herhangi biri: kayıt her durumda CORE'undur, yeni emir olarak alınmaz. Bağı koparılan kayıt ErpID'yle geri bağlanmaz.
export async function coreAdimBulucu(db: Db): Promise<(x: { smartesId: number; no: string; erpId: string | null; operasyon: string | null }) => number | null> {
  const r = await db.sorgu<{ isEmriId: number; no: string; smartesId: number | null; operasyon: string | null }>(
    'SELECT is_emri_id AS "isEmriId", btrim(smartes_is_emri_no) AS no, smartes_id::float8 AS "smartesId", operasyon FROM smartes_giden ORDER BY is_emri_id');
  const kopan = new Set((await db.sorgu<{ id: number }>(
    `SELECT x.id::float8 AS id FROM (SELECT DISTINCT ON (smartes_id) smartes_id AS id, tur FROM smartes_bag_olayi WHERE smartes_id IS NOT NULL AND tur <> 'pasif' ORDER BY smartes_id, id DESC) x WHERE x.tur = 'koparildi'`)).map((x) => x.id));
  const kimlikler = new Set(r.map((x) => x.isEmriId));
  const kaydaGore = new Map(r.flatMap((x) => (x.smartesId === null ? [] : [[x.smartesId, x.isEmriId] as const])));
  const noyaGore = new Map<string, typeof r>();
  for (const x of r) noyaGore.set(x.no, [...(noyaGore.get(x.no) ?? []), x]);
  return (x) => {
    const ayni = noyaGore.get(x.no.trim()) ?? [];
    const bulunan = kaydaGore.get(x.smartesId) ?? (ayni.find((y) => y.operasyon !== null && bilgiKodu(y.operasyon) === bilgiKodu(x.operasyon)) ?? ayni.at(-1))?.isEmriId;
    if (bulunan !== undefined) return bulunan;
    const e = x.erpId !== null && /^\d{1,9}$/.test(x.erpId.trim()) ? Number(x.erpId.trim()) : null;
    return e !== null && kimlikler.has(e) && !kopan.has(x.smartesId) ? e : null;
  };
}

export async function aynaDurumlari(db: Db, kimlikler: readonly number[]): Promise<Map<number, AynaDurumu>> {
  const r = await db.sorgu<{ id: string; durum: AynaDurumu }>(`SELECT smartes_id::text AS id, durum FROM smartes_is_emri WHERE smartes_id = ANY($1::bigint[])`, [kimlikler]);
  return new Map(r.map((x) => [Number(x.id), x.durum]));
}

export async function aynaYaz(db: Db, satirlar: readonly (AynaSatiri & { durum: AynaDurumu; isEmriId: number | null })[], zaman: Date): Promise<void> {
  if (satirlar.length === 0) return;
  const gelen = satirlar.map((x) => ({
    smartes_id: x.smartesId, smartes_no: x.no, takip_no: x.takipNo, stok: x.stok, operasyon: x.operasyon, istasyon: x.istasyon, makine: x.makine,
    adet: x.adet, uretilen: x.uretilen, is_emri_tarihi: x.isEmriTarihi, termin: x.termin, pasif: x.pasif, bitti: x.bitti, smartes_guncelleme: x.guncelleme,
    erp_id: x.erpId, ham: x.ham, durum: x.durum, is_emri_id: x.isEmriId, proje: x.proje, proje_bilinmiyor: x.projeBilinmiyor,
  }));
  // Taban: senkron açılana (ilk tam okuma bitene) kadar satırın son görülen üretilen adedi; açılıştan sonra sabit, o zaman ilk görülen satırda 0.
  await db.sorgu(
    `INSERT INTO smartes_is_emri (smartes_id, smartes_no, takip_no, stok, operasyon, istasyon, makine, adet, uretilen, taban_uretilen, is_emri_tarihi, termin,
                                  pasif, bitti, smartes_guncelleme, erp_id, ham, durum, is_emri_id, proje, ilk_okuma, son_okuma)
     SELECT x.smartes_id, x.smartes_no, x.takip_no, x.stok, x.operasyon, x.istasyon, x.makine, x.adet, x.uretilen,
            CASE WHEN (SELECT acilis_ani FROM smartes_is_emri_okuma WHERE tek) IS NULL THEN coalesce(x.uretilen, 0) ELSE 0 END,
            x.is_emri_tarihi, x.termin, x.pasif, x.bitti, x.smartes_guncelleme, x.erp_id, x.ham, x.durum, x.is_emri_id,
            -- 4584: ProjectList okunamadıysa satırın projesi bilinmiyor: aynadaki önceki çözüm kalır.
            CASE WHEN x.proje_bilinmiyor THEN (SELECT o.proje FROM smartes_is_emri o WHERE o.smartes_id = x.smartes_id) ELSE x.proje END, $2, $2
       FROM jsonb_to_recordset($1::jsonb) AS x(smartes_id bigint, smartes_no text, takip_no text, stok text, operasyon text, istasyon text, makine text,
            adet numeric, uretilen numeric, is_emri_tarihi timestamptz, termin timestamptz, pasif boolean, bitti boolean, smartes_guncelleme timestamptz,
            erp_id text, ham jsonb, durum text, is_emri_id int, proje text, proje_bilinmiyor boolean)
     ON CONFLICT (smartes_id) DO UPDATE SET smartes_no = EXCLUDED.smartes_no, takip_no = EXCLUDED.takip_no, stok = EXCLUDED.stok, operasyon = EXCLUDED.operasyon,
       istasyon = EXCLUDED.istasyon, makine = EXCLUDED.makine, adet = EXCLUDED.adet, uretilen = EXCLUDED.uretilen, is_emri_tarihi = EXCLUDED.is_emri_tarihi,
       termin = EXCLUDED.termin, pasif = EXCLUDED.pasif, bitti = EXCLUDED.bitti, silindi = false, smartes_guncelleme = EXCLUDED.smartes_guncelleme,
       erp_id = EXCLUDED.erp_id, ham = EXCLUDED.ham,
       proje = EXCLUDED.proje,
       -- 4531 D3: alım turu arada satırı almışsa (okuma alındıdan önce okunduysa) alındı korunur; CORE'un gönderdiği satır her zaman core.
       durum = CASE WHEN smartes_is_emri.durum = 'alindi' AND EXCLUDED.durum <> 'core' THEN 'alindi' ELSE EXCLUDED.durum END, is_emri_id = EXCLUDED.is_emri_id, son_okuma = EXCLUDED.son_okuma,
       adim_id = CASE WHEN smartes_is_emri.durum = 'alindi' AND EXCLUDED.durum <> 'core' THEN smartes_is_emri.adim_id END,
       taban_uretilen = CASE WHEN (SELECT acilis_ani FROM smartes_is_emri_okuma WHERE tek) IS NULL THEN EXCLUDED.taban_uretilen ELSE smartes_is_emri.taban_uretilen END`,
    [JSON.stringify(gelen), zaman],
  );
}

// Tam okumada görülmeyen satır SmartES'te silinmiştir; yalnız taranan aralıktaki (iş emri tarihi alt sınırdan yeni) satırlar. Durum ve
// adım bağı değişmez: yeniden görülen satır silindi işaretini kaybeder, bağıyla devam eder.
// 4677: hiç satır görmeyen tam okuma silinmişlik kanıtı değildir (servis hata vermeden boş dönmüş olabilir): işaret yazılmaz, null döner.
export async function aynaSilinenleriKapat(db: Db, tamBaslangic: Date, alt: Date): Promise<number | null> {
  const goruldu = await db.tek<{ var: boolean; eski: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM smartes_is_emri WHERE son_okuma >= $1) AS var,
            EXISTS (SELECT 1 FROM smartes_is_emri WHERE NOT silindi AND son_okuma < $1 AND is_emri_tarihi >= $2) AS eski`, [tamBaslangic, alt]);
  if (goruldu?.var !== true) return goruldu?.eski === true ? null : 0;
  const r = await db.sorgu<{ smartes_id: string }>(
    `UPDATE smartes_is_emri SET silindi = true WHERE NOT silindi AND son_okuma < $1 AND is_emri_tarihi >= $2 RETURNING smartes_id`, [tamBaslangic, alt]);
  return r.length;
}

/* ---------------- 4677: SmartES'te kapanan emrin CORE kapanışı ---------------- */

// Verilen satırların iş emri numaralarındaki bütün satırlar. kilit: kapanış komutu sürerken ayna satırı değişmesin.
export async function kapanisSatirlari(db: Db, smartesIdleri: readonly number[], kilit: boolean): Promise<(KapanisSatiri & { grup: string })[]> {
  if (smartesIdleri.length === 0) return [];
  const r = await db.sorgu<Omit<KapanisSatiri, 'smartesId' | 'uretilen'> & { smartesId: string; uretilen: string | null; grup: string }>(
    `SELECT e.smartes_id::text AS "smartesId", ${alimGrubu('e.')} AS grup, e.pasif, e.bitti, e.silindi, e.uretilen::text AS uretilen,
            e.taban_yazilan IS NOT NULL AS "tabanYazildi", e.gecmis_sayim_bitti IS NOT NULL AS "gecmisBitti"
       FROM smartes_is_emri e
      WHERE ${alimGrubu('e.')} IN (SELECT ${alimGrubu('x.')} FROM smartes_is_emri x WHERE x.smartes_id = ANY($1::bigint[]))
      ORDER BY e.smartes_id${kilit ? ' FOR SHARE OF e' : ''}`, [smartesIdleri]);
  return r.map((x) => ({ ...x, smartesId: Number(x.smartesId), uretilen: x.uretilen === null ? null : Number(x.uretilen) }));
}

// İş emri numarası başına CORE'a yazılmamış sayım ve fire (sayim) ile hareket.
export async function yazilmamisKayitlar(db: Db, gruplar: readonly string[]): Promise<Map<string, { sayim: number; hareket: number }>> {
  if (gruplar.length === 0) return new Map();
  const r = await db.sorgu<{ grup: string; sayim: number; hareket: number }>(
    `SELECT k.grup, sum(k.sayim)::int AS sayim, sum(k.hareket)::int AS hareket FROM (
       SELECT btrim(d.is_emri_no) AS grup, 1 AS sayim, 0 AS hareket FROM smartes_adet_onayi o ${ONAY_KAYNAGI} WHERE o.durum IN ('bekliyor', 'hata')
       UNION ALL
       SELECT btrim(d.is_emri_no), 0, 1 FROM smartes_hareket h JOIN smartes_is_emri_durumu d USING (smartes_id)
        WHERE h.durum IN ('bekliyor', 'kisi-bekliyor', 'hata')) k
      WHERE k.grup = ANY($1::text[]) GROUP BY k.grup`, [[...new Set(gruplar)]]);
  return new Map(r.map((x) => [x.grup, { sayim: x.sayim, hareket: x.hareket }]));
}

// Aynı ileti günlükte sinirdan yeni varsa yeniden yazılmaz (kapanış beş dakikada bir denenir).
export async function gunlukteVarMi(db: Db, akis: string, ileti: string, sinir: Date): Promise<boolean> {
  return (await db.tek<{ id: number }>(
    'SELECT id::int AS id FROM smartes_akis_gunlugu WHERE akis = $1 AND ileti = $2 AND zaman > $3 LIMIT 1', [akis, ileti, sinir])) !== null;
}

// Bir grubun emri aynı anda alınmaz ve devralınmaz.
export const alimGrubuKilidi = (grup: string): string => `smartes-alim:${grup}`;

// Kapanmış emrin satırında bekleyen hareketler bir daha denenmez.
export async function hareketleriKapat(db: Db, smartesId: number, hata: string): Promise<void> {
  await db.sorgu("UPDATE smartes_hareket SET durum = 'hata', hata = $2 WHERE smartes_id = $1 AND durum IN ('bekliyor', 'kisi-bekliyor', 'hata')", [smartesId, hata]);
}

/* ---------------- 4531 D3: aynadan CORE emri ---------------- */

// Bekleyen satırı olan grupların bütün satırları (silinmiş dahil; karar kuralı ayıklar). Grup takip numarası, yoksa iş emri numarası.
// 4584: grup iş emri numarasıdır (kurallar alimGrubu ile aynı ifade).
const alimGrubu = (t: string): string => `btrim(${t}smartes_no)`;
// 4556: grup bir kez: tek grubun satırları ($2) ya da bekleyen ilk N grup ($1).
// 4584: son kararı "yok-say" olan grup; tur bunları almaz (tek grup istendiğinde servis ayrıca bakar).
const YOK_SAYILAN = `(SELECT DISTINCT ON (grup) grup, tur FROM smartes_eksik_karari ORDER BY grup, id DESC)`;
export async function alimSatirlari(
  db: Db, grupSiniri: number, tekGrup: string | null = null, yokSayilanlarDahil = false,
): Promise<(AlimSatiri & { grup: string })[]> {
  const r = await db.sorgu<Omit<AlimSatiri, 'smartesId' | 'adet'> & { smartesId: string; adet: string | null; grup: string }>(
    `WITH y AS (SELECT grup FROM ${YOK_SAYILAN} k WHERE k.tur = 'yok-say'),
          g AS (SELECT DISTINCT ${alimGrubu('')} AS grup FROM smartes_is_emri
                 WHERE ($2::text IS NULL AND durum = 'bekliyor' AND NOT silindi AND ($3 OR ${alimGrubu('')} NOT IN (SELECT grup FROM y)))
                    OR ${alimGrubu('')} = $2 ORDER BY 1 LIMIT $1)
     SELECT e.smartes_id::text AS "smartesId", e.smartes_no AS no, e.takip_no AS "takipNo", e.stok, e.operasyon, e.adet::text AS adet, e.termin,
            e.pasif, e.bitti, e.silindi, e.durum, e.ham, e.proje, ${alimGrubu('e.')} AS grup
       FROM smartes_is_emri e JOIN g ON g.grup = ${alimGrubu('e.')}
      ORDER BY grup, e.smartes_id`,
    [grupSiniri, tekGrup, yokSayilanlarDahil],
  );
  return r.map((x) => ({ ...x, smartesId: Number(x.smartesId), adet: x.adet === null ? null : Number(x.adet) }));
}

export interface EksikKarari { grup: string; tur: 'yok-say' | 'geri-al'; gerekce: string | null; kisiId: number; zaman: Date }
export async function sonEksikKararlari(db: Db, gruplar: readonly string[]): Promise<Map<string, EksikKarari>> {
  if (gruplar.length === 0) return new Map();
  const r = await db.sorgu<EksikKarari>(
    `SELECT DISTINCT ON (grup) grup, tur, gerekce, kisi_id AS "kisiId", zaman FROM smartes_eksik_karari WHERE grup = ANY($1::text[]) ORDER BY grup, id DESC`,
    [[...new Set(gruplar)]],
  );
  return new Map(r.map((x) => [x.grup, x]));
}
export async function eksikKarariYaz(db: Db, k: Omit<EksikKarari, 'zaman'>): Promise<void> {
  await db.sorgu('INSERT INTO smartes_eksik_karari (grup, tur, gerekce, kisi_id) VALUES ($1, $2, $3, $4)', [k.grup, k.tur, k.gerekce, k.kisiId]);
}

export async function alimEksikleriYaz(db: Db, eksikler: ReadonlyMap<number, readonly string[]>): Promise<void> {
  if (eksikler.size === 0) return;
  await db.sorgu(
    `UPDATE smartes_is_emri e SET eksikler = ARRAY(SELECT jsonb_array_elements_text(x.eksikler))
       FROM jsonb_to_recordset($1::jsonb) AS x(smartes_id bigint, eksikler jsonb) WHERE e.smartes_id = x.smartes_id`,
    [JSON.stringify([...eksikler].map(([smartesId, e]) => ({ smartes_id: smartesId, eksikler: e })))],
  );
}

// 4619: geçmiş sayım okuması adayları: alınmış, bağlı, tabanı yazılmış (taban yazımı kuyruktayken okunursa imleç ilerler, açılış ile ilk
// okuma arasındaki kayıtlar bir daha okunmazdı) ve okuması bitmemiş satırların SmartES iş emri no'su. Emrin açık olduğunu çağıran denetler.
export interface GecmisSayimGrubu { no: string; imlec: Date | null; adimlar: number[] }
export async function gecmisSayimAdaylari(db: Db): Promise<GecmisSayimGrubu[]> {
  return db.sorgu<GecmisSayimGrubu>(
    `SELECT smartes_no AS no, min(gecmis_sayim_imlec) AS imlec, array_agg(DISTINCT adim_id) AS adimlar
       FROM smartes_is_emri WHERE durum = 'alindi' AND adim_id IS NOT NULL AND gecmis_sayim_bitti IS NULL
      GROUP BY smartes_no HAVING bool_and(taban_yazilan IS NOT NULL) ORDER BY smartes_no`);
}
// Başarılı pencere imleci ilerletir ve hatayı siler; bitti doluysa okuma biter. Yalnız bitmemiş alınmış satırlar.
export async function gecmisSayimIlerle(db: Db, no: string, imlec: Date, bitti: Date | null): Promise<void> {
  await db.sorgu(
    `UPDATE smartes_is_emri SET gecmis_sayim_imlec = $2, gecmis_sayim_bitti = $3, gecmis_sayim_hata = NULL
      WHERE smartes_no = $1 AND durum = 'alindi' AND gecmis_sayim_bitti IS NULL`, [no, imlec, bitti]);
}
export async function gecmisSayimHatasi(db: Db, no: string, ileti: string): Promise<void> {
  await db.sorgu(
    `UPDATE smartes_is_emri SET gecmis_sayim_hata = $2 WHERE smartes_no = $1 AND durum = 'alindi' AND gecmis_sayim_bitti IS NULL`, [no, ileti]);
}
// 4619: geçmiş okuması hata almış ya da bitmiş alınmış satırlar ("SmartES'te eksik" sekmesinde fark ve hata için); alım satırı biçiminde.
export async function gecmisSayimEksikSatirlari(db: Db, sinir: number): Promise<(AlimSatiri & { grup: string; adimId: number })[]> {
  const r = await db.sorgu<Omit<AlimSatiri, 'smartesId' | 'adet'> & { smartesId: string; adet: string | null; grup: string; adimId: number }>(
    `SELECT e.smartes_id::text AS "smartesId", e.smartes_no AS no, e.takip_no AS "takipNo", e.stok, e.operasyon, e.adet::text AS adet, e.termin,
            e.pasif, e.bitti, e.silindi, e.durum, e.ham, e.proje, ${alimGrubu('e.')} AS grup, e.adim_id AS "adimId"
       FROM smartes_is_emri e
      WHERE e.durum = 'alindi' AND e.adim_id IS NOT NULL AND e.taban_yazilan IS NOT NULL
        AND (e.gecmis_sayim_bitti IS NOT NULL OR e.gecmis_sayim_hata IS NOT NULL)
      ORDER BY grup, e.smartes_id LIMIT $1`,
    [sinir],
  );
  return r.map((x) => ({ ...x, smartesId: Number(x.smartesId), adet: x.adet === null ? null : Number(x.adet) }));
}
// Emir ekranı için adım başına geçmiş okuma durumu ve aynadaki üretilen adet (fark CORE sayımıyla çağıranda hesaplanır).
export interface GecmisSayimDurumu { adim: number; uretilen: number | null; imlec: Date | null; bitti: Date | null; hata: string | null; tabanli: boolean }
export async function gecmisSayimDurumlari(db: Db, isEmriIdleri: readonly number[]): Promise<GecmisSayimDurumu[]> {
  if (isEmriIdleri.length === 0) return [];
  return (await db.sorgu<Omit<GecmisSayimDurumu, 'uretilen'> & { uretilen: string | null }>(
    `SELECT adim_id AS adim, sum(uretilen)::text AS uretilen, min(gecmis_sayim_imlec) AS imlec, max(gecmis_sayim_bitti) AS bitti,
            max(gecmis_sayim_hata) AS hata, bool_and(taban_yazilan IS NOT NULL) AS tabanli
       FROM smartes_is_emri WHERE adim_id = ANY($1::int[]) AND durum = 'alindi' GROUP BY adim_id`, [isEmriIdleri]))
    .map((x) => ({ ...x, uretilen: x.uretilen === null ? null : Number(x.uretilen) }));
}

// 4619: CORE adımına bağlı (alınmış) SmartES satırının iş emri numarası; bağı olmayan adım haritada yok.
export async function alinanAdimNolari(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, string>> {
  if (isEmriIdleri.length === 0) return new Map();
  const r = await db.sorgu<{ adim: number; no: string }>(
    'SELECT adim_id AS adim, smartes_no AS no FROM smartes_is_emri WHERE adim_id = ANY($1::int[]) ORDER BY smartes_id', [isEmriIdleri]);
  return new Map(r.map((x) => [x.adim, x.no]));
}

// Alınan satırlar: CORE emrinin adımına bağlı olanlar (bağ uretim-emirleri adımında, SmartES satırı başına tek). 4531 D3c: adımın
// kimliği aynada da tutulur (makine kayıtları SmartES iş emri no'sundan bu bağla adıma yazılır); alınmış ama bağı yazılmamış satır onarılır.
export async function alindiYaz(db: Db, adimlar: ReadonlyMap<number, number>): Promise<void> {
  if (adimlar.size === 0) return;
  await db.sorgu(
    `UPDATE smartes_is_emri e SET durum = 'alindi', eksikler = '{}', adim_id = x.adim_id
       FROM jsonb_to_recordset($1::jsonb) AS x(smartes_id bigint, adim_id int)
      WHERE e.smartes_id = x.smartes_id AND (e.durum IN ('bekliyor', 'kapandi') OR (e.durum = 'alindi' AND (e.adim_id IS DISTINCT FROM x.adim_id OR e.eksikler <> '{}')))`,
    [JSON.stringify([...adimlar].map(([smartesId, adimId]) => ({ smartes_id: smartesId, adim_id: adimId })))],
  );
}

// 4531 D3c2: tabanı emre yazılacak alınmış satırlar ve aynı grubun öbür satırları (j'nin devri öncülün tabanını ister); kimlik verilirse
// yalnız onlar (açılan emrin satırları, alındı yazılmadan önce). Emir gruplaması uretim-emirleri bağıyla serviste yapılır.
export async function tabanSatirlari(db: Db, smartesIdleri: readonly number[] | null = null): Promise<{ smartesId: number; adimId: number; taban: number; uretilen: number | null; bitti: boolean; isEmriTarihi: string | null; yazildi: boolean }[]> {
  const r = await db.sorgu<{ smartesId: string; adimId: number; taban: string; uretilen: string | null; bitti: boolean; isEmriTarihi: string | null; yazildi: boolean }>(
    `SELECT smartes_id::text AS "smartesId", adim_id AS "adimId", taban_uretilen::text AS taban, uretilen::text AS uretilen, bitti,
            to_char(is_emri_tarihi AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "isEmriTarihi", taban_yazilan IS NOT NULL AS yazildi
       FROM smartes_is_emri
      WHERE ${smartesIdleri === null
    ? `durum = 'alindi' AND adim_id IS NOT NULL
        AND ${alimGrubu('')} IN (SELECT ${alimGrubu('')} FROM smartes_is_emri WHERE durum = 'alindi' AND adim_id IS NOT NULL AND taban_yazilan IS NULL)`
    : 'smartes_id = ANY($1::bigint[])'}
      ORDER BY smartes_id`, smartesIdleri === null ? [] : [smartesIdleri]);
  return r.map((x) => ({ ...x, smartesId: Number(x.smartesId), taban: Number(x.taban), uretilen: x.uretilen === null ? null : Number(x.uretilen) }));
}

export async function tabanYazildi(db: Db, smartesIdleri: readonly number[]): Promise<void> {
  if (smartesIdleri.length === 0) return;
  await db.sorgu(`UPDATE smartes_is_emri SET taban_yazilan = taban_uretilen WHERE smartes_id = ANY($1::bigint[]) AND taban_yazilan IS NULL`, [smartesIdleri]);
}

// 4531 D3c: alınmış satırların bağlı adımları; adımı silinmiş (deneme temizliği) satır bağ-koptu eksiğiyle görünür.
export async function alinanSatirlar(db: Db): Promise<{ smartesId: number; adimId: number | null; eksikler: string[] }[]> {
  const r = await db.sorgu<{ smartesId: string; adimId: number | null; eksikler: string[] }>(
    `SELECT smartes_id::text AS "smartesId", adim_id AS "adimId", eksikler FROM smartes_is_emri WHERE durum = 'alindi' ORDER BY smartes_id`);
  return r.map((x) => ({ ...x, smartesId: Number(x.smartesId) }));
}

// 4556: "SmartES'te eksik" sekmesinin sayısı: bekleyen satırı olan, alınmış ya da CORE'un gönderdiği satır taşımayan grup.
export async function eksikGrupSay(db: Db): Promise<number> {
  return (await db.tek<{ n: number }>(
    `SELECT count(*)::int AS n FROM (SELECT ${alimGrubu('')} FROM smartes_is_emri GROUP BY 1
       HAVING bool_or(durum = 'bekliyor' AND NOT silindi AND NOT pasif AND NOT bitti) AND NOT bool_or(durum IN ('alindi', 'core'))) g`))?.n ?? 0;
}
// Sekmenin satırları için ek alanlar (alım satırında yok): istasyon, makine, üretilen, aynadaki eksikler.
export interface EksikSatirAyrintisi {
  istasyon: string | null; makine: string | null; adet: number | null; uretilen: number | null; eksikler: string[];
  isEmriTarihi: Date | null; smartesGuncelleme: Date | null; ilkOkuma: Date;
}
export async function eksikSatirAyrintilari(db: Db, smartesIdleri: readonly number[]): Promise<Map<number, EksikSatirAyrintisi>> {
  if (smartesIdleri.length === 0) return new Map();
  const r = await db.sorgu<{ id: string; adet: string | null; uretilen: string | null } & Omit<EksikSatirAyrintisi, 'adet' | 'uretilen'>>(
    `SELECT smartes_id::text AS id, istasyon, makine, adet::text AS adet, uretilen::text AS uretilen, eksikler, is_emri_tarihi AS "isEmriTarihi",
            smartes_guncelleme AS "smartesGuncelleme", ilk_okuma AS "ilkOkuma"
       FROM smartes_is_emri WHERE smartes_id = ANY($1::bigint[])`, [smartesIdleri]);
  const sayi = (d: string | null) => (d === null ? null : Number(d));
  return new Map(r.map(({ id, adet, uretilen, ...x }) => [Number(id), { ...x, adet: sayi(adet), uretilen: sayi(uretilen) }]));
}
