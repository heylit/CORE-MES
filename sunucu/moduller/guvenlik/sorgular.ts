import type { Db } from '#cekirdek/db.ts';
import { islemKilidiDene } from '#cekirdek/kilit.ts';
import { siralamaSql } from '#cekirdek/liste.ts';
import type { Dilim, SiralamaIstegi, SiralamaTanimi } from '#cekirdek/liste.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { AlarmDurumu, AlarmGorunumu, Onem, RetNedeni, Sinyal } from '#paylasilan/sozlesme/guvenlik.ts';
import type { Bulgu, CihazTaramaOzeti, KisiRetOzeti } from './kurallar.ts';

export interface AlarmSatiri {
  id: number;
  sinyal: Sinyal;
  onem: Onem;
  kullaniciAdi: string | null;
  ip: string | null;
  kisiId: number | null;
  gozlenenSayi: number;
  tekrarSayisi: number;
  ilkGoruldu: string;
  sonGoruldu: string;
  durum: AlarmDurumu;
  onaylayanKisiId: number | null;
  onaylandi: string | null;
  kapatanKisiId: number | null;
  kapandi: string | null;
  kapanisNotu: string | null;
  surum: number;
}

const SECIM = `a.id::int AS id, a.sinyal, a.onem, a.kullanici_adi AS "kullaniciAdi", a.ip, a.kisi_id AS "kisiId",
  a.gozlenen_sayi AS "gozlenenSayi", a.tekrar_sayisi AS "tekrarSayisi",
  ${zamanMetni('a.ilk_goruldu')} AS "ilkGoruldu", ${zamanMetni('a.son_goruldu')} AS "sonGoruldu", a.durum,
  a.onaylayan_kisi_id AS "onaylayanKisiId", ${zamanMetni('a.onaylandi')} AS onaylandi,
  a.kapatan_kisi_id AS "kapatanKisiId", ${zamanMetni('a.kapandi')} AS kapandi, a.kapanis_notu AS "kapanisNotu", a.surum`;

// G-18: önce önem, sonra son görülme (yeni önce); eşitte kimlik.
const SIRA = `CASE a.onem WHEN 'kritik' THEN 0 WHEN 'yuksek' THEN 1 ELSE 2 END, a.son_goruldu DESC, a.id DESC`;

// Taramanın kendi kilidi: zamanlayıcının iş kilidinden ayrıdır ki tarama başka yoldan çağrılsa da tek kopya koşsun (G-15).
export async function taramaKilidiAl(db: Db): Promise<boolean> {
  return islemKilidiDene(db, 'guvenlik-taramasi');
}

export async function veritabaniSaati(db: Db): Promise<string> {
  const r = await db.tek<{ simdi: string }>(`SELECT ${zamanMetni('now()')} AS simdi`);
  if (r === null) throw new Error('Veritabanı saati okunamadı.');
  return r.simdi;
}

export type AcikAlarm = Pick<AlarmSatiri, 'id' | 'sinyal' | 'kullaniciAdi' | 'ip' | 'kisiId' | 'gozlenenSayi' | 'sonGoruldu'>;

export function kapanmamisAlarmlar(db: Db): Promise<AcikAlarm[]> {
  return db.sorgu<AcikAlarm>(
    `SELECT a.id::int AS id, a.sinyal, a.kullanici_adi AS "kullaniciAdi", a.ip, a.kisi_id AS "kisiId", a.gozlenen_sayi AS "gozlenenSayi",
            ${zamanMetni('a.son_goruldu')} AS "sonGoruldu"
       FROM guvenlik_alarmi a WHERE a.durum <> 'kapandi'`,
  );
}

export interface KapanmisAlarm { sinyal: Sinyal; kullaniciAdi: string | null; ip: string | null; kisiId: number | null; gozlenenSayi: number; sonGoruldu: string }

// Pencere içinde kapanmış alarmların kaynağa göre en yeni son görülmesi ve en büyük sayısı (K27 a): kapanıştan sonra yeni olay
// yoksa aynı kaynağa alarm açılmaz.
export function kapanmisAlarmlar(db: Db, pencereSn: number): Promise<KapanmisAlarm[]> {
  return db.sorgu<KapanmisAlarm>(
    `SELECT sinyal, kullanici_adi AS "kullaniciAdi", ip, kisi_id AS "kisiId", max(gozlenen_sayi)::int AS "gozlenenSayi",
            ${zamanMetni('max(son_goruldu)')} AS "sonGoruldu"
       FROM guvenlik_alarmi
      WHERE durum = 'kapandi' AND kapandi > now() - make_interval(secs => $1)
      GROUP BY sinyal, kullanici_adi, ip, kisi_id`,
    [pencereSn],
  );
}

// Kapanmış hesap-kilidi alarmlarının ada göre en yeni son görülmesi; yalnız pencere içindeki kilitlerle karşılaştırılır.
export async function kapanmisKilitAlarmlari(db: Db, pencereSn: number): Promise<Map<string, string>> {
  const satirlar = await db.sorgu<{ kullaniciAdi: string; sonGoruldu: string }>(
    `SELECT kullanici_adi AS "kullaniciAdi", ${zamanMetni('max(son_goruldu)')} AS "sonGoruldu"
       FROM guvenlik_alarmi
      WHERE sinyal = 'hesap-kilidi' AND durum = 'kapandi' AND son_goruldu > now() - make_interval(secs => $1)
      GROUP BY kullanici_adi`,
    [pencereSn],
  );
  return new Map(satirlar.map((r) => [r.kullaniciAdi, r.sonGoruldu]));
}

// Aynı kaynakta kapanmamış alarm varsa (G-06) açılmaz, null döner.
export async function alarmAc(db: Db, b: Bulgu): Promise<number | null> {
  const r = await db.tek<{ id: number }>(
    `INSERT INTO guvenlik_alarmi (sinyal, onem, kullanici_adi, ip, kisi_id, gozlenen_sayi, ilk_goruldu, son_goruldu)
     VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz, $7::timestamptz)
     ON CONFLICT (sinyal, coalesce(kullanici_adi, ''), coalesce(ip, ''), coalesce(kisi_id, 0)) WHERE durum <> 'kapandi' DO NOTHING
     RETURNING id::int AS id`,
    [b.sinyal, b.onem, b.kullaniciAdi, b.ip, b.kisiId, b.sayi, b.sonOlay],
  );
  return r?.id ?? null;
}

// Tarama sayaçları günceller, sürümü artırmaz: sürüm insan kararlarını (onay, kapanış) korur; koşul sürdükçe her dakika
// artsaydı ekrandaki onay her seferinde eski sürüme düşerdi.
export async function alarmSayaclariniYaz(db: Db, id: number, g: { gozlenenSayi: number; sonGoruldu: string }): Promise<boolean> {
  const satirlar = await db.sorgu(
    `UPDATE guvenlik_alarmi SET gozlenen_sayi = $2, son_goruldu = $3::timestamptz, tekrar_sayisi = tekrar_sayisi + 1
      WHERE id = $1 AND durum <> 'kapandi' RETURNING id`,
    [id, g.gozlenenSayi, g.sonGoruldu],
  );
  return satirlar.length > 0;
}

export async function taramaDefterineYaz(db: Db, yeniAlarm: number, guncellenenAlarm: number): Promise<void> {
  await db.sorgu('INSERT INTO guvenlik_taramasi (yeni_alarm, guncellenen_alarm) VALUES ($1, $2)', [yeniAlarm, guncellenenAlarm]);
}

export async function taramaDurumunuYaz(db: Db): Promise<void> {
  await db.sorgu(
    'INSERT INTO guvenlik_tarama_durumu (tek, son_tarama) VALUES (true, now()) ON CONFLICT (tek) DO UPDATE SET son_tarama = EXCLUDED.son_tarama',
  );
}

export async function sonTaramaZamani(db: Db): Promise<string | null> {
  const r = await db.tek<{ son: string }>(`SELECT ${zamanMetni('son_tarama')} AS son FROM guvenlik_tarama_durumu`);
  return r?.son ?? null;
}

// Saklama süresi dolmuş kapanmış alarmlar ve defter satırları; sınırı tetikleyici de denetler.
export async function eskileriSil(db: Db, gun: number): Promise<number> {
  const alarmlar = await db.sorgu(
    "DELETE FROM guvenlik_alarmi WHERE durum = 'kapandi' AND kapandi < now() - make_interval(days => $1) RETURNING id",
    [gun],
  );
  const taramalar = await db.sorgu('DELETE FROM guvenlik_taramasi WHERE calisti < now() - make_interval(days => $1) RETURNING id', [gun]);
  return alarmlar.length + taramalar.length;
}

const GORUNUM_SUZGECI: Readonly<Record<AlarmGorunumu, string>> = {
  etkin: "a.durum <> 'kapandi'",
  acik: "a.durum = 'acik'",
  onaylandi: "a.durum = 'onaylandi'",
  kapandi: "a.durum = 'kapandi'",
  hepsi: 'true',
};

export async function alarmSay(db: Db, gorunum: AlarmGorunumu): Promise<number> {
  const r = await db.tek<{ toplam: number }>(`SELECT count(*)::int AS toplam FROM guvenlik_alarmi a WHERE ${GORUNUM_SUZGECI[gorunum]}`);
  return r?.toplam ?? 0;
}

const ALARM_SIRALAMASI: SiralamaTanimi<'son'> = { sutunlar: { son: 'a.son_goruldu' }, ikincil: 'a.id' };
// Sıra istenmemişse önce önem, sonra zaman.
export function alarmSatirlari(db: Db, gorunum: AlarmGorunumu, siralama: SiralamaIstegi<'son'>, dilim: Dilim): Promise<AlarmSatiri[]> {
  return db.sorgu<AlarmSatiri>(
    `SELECT ${SECIM} FROM guvenlik_alarmi a WHERE ${GORUNUM_SUZGECI[gorunum]} ORDER BY ${siralama.sirala === undefined ? SIRA : siralamaSql(ALARM_SIRALAMASI, siralama)} LIMIT $1 OFFSET $2`,
    [dilim.sinir, dilim.atla],
  );
}

export function sonAlarmlar(db: Db, sinir: number): Promise<AlarmSatiri[]> {
  return db.sorgu<AlarmSatiri>(`SELECT ${SECIM} FROM guvenlik_alarmi a ORDER BY a.son_goruldu DESC, a.id DESC LIMIT $1`, [sinir]);
}

export function alarmBul(db: Db, id: number): Promise<AlarmSatiri | null> {
  return db.tek<AlarmSatiri>(`SELECT ${SECIM} FROM guvenlik_alarmi a WHERE a.id = $1`, [id]);
}

// Durum kuralı kilitli satırda okunur: eşzamanlı onay ve kapatma sıraya girer.
export function alarmKilitle(db: Db, id: number): Promise<AlarmSatiri | null> {
  return db.tek<AlarmSatiri>(`SELECT ${SECIM} FROM guvenlik_alarmi a WHERE a.id = $1 FOR UPDATE`, [id]);
}

export async function alarmVarMi(db: Db, id: number): Promise<boolean> {
  return (await db.tek('SELECT 1 FROM guvenlik_alarmi WHERE id = $1', [id])) !== null;
}

export function alarmOnayla(db: Db, id: number, surum: number, kisiId: number): Promise<AlarmSatiri | null> {
  return db.tek<AlarmSatiri>(
    `UPDATE guvenlik_alarmi a SET durum = 'onaylandi', onaylayan_kisi_id = $3, onaylandi = now(), surum = surum + 1
      WHERE a.id = $1 AND a.surum = $2 RETURNING ${SECIM}`,
    [id, surum, kisiId],
  );
}

export function alarmKapat(db: Db, id: number, surum: number, kisiId: number, not: string): Promise<AlarmSatiri | null> {
  return db.tek<AlarmSatiri>(
    `UPDATE guvenlik_alarmi a SET durum = 'kapandi', kapatan_kisi_id = $3, kapandi = now(), kapanis_notu = $4, surum = surum + 1
      WHERE a.id = $1 AND a.surum = $2 RETURNING ${SECIM}`,
    [id, surum, kisiId, not],
  );
}

export interface DurumSayilari { kritik: number; yuksek: number; orta: number; onaylandi: number }

export async function durumSayilari(db: Db): Promise<DurumSayilari> {
  const r = await db.tek<DurumSayilari>(
    `SELECT (count(*) FILTER (WHERE durum = 'acik' AND onem = 'kritik'))::int AS kritik,
            (count(*) FILTER (WHERE durum = 'acik' AND onem = 'yuksek'))::int AS yuksek,
            (count(*) FILTER (WHERE durum = 'acik' AND onem = 'orta'))::int AS orta,
            (count(*) FILTER (WHERE durum = 'onaylandi'))::int AS onaylandi
       FROM guvenlik_alarmi WHERE durum <> 'kapandi'`,
  );
  return r ?? { kritik: 0, yuksek: 0, orta: 0, onaylandi: 0 };
}

// Reddedilen istekler (1363 a): çekirdeğin tamponundan boşaltılan olaylar tek sorguyla yazılır.
export interface RetGirdisi { zaman: Date; neden: RetNedeni; kisiId: number | null; yontem: string; yol: string; ip: string | null }

export async function retOlaylariniYaz(db: Db, olaylar: readonly RetGirdisi[]): Promise<number> {
  if (olaylar.length === 0) return 0;
  const satirlar = await db.sorgu(
    `INSERT INTO guvenlik_red_olayi (zaman, neden, kisi_id, yontem, yol, ip)
     SELECT * FROM unnest($1::timestamptz[], $2::text[], $3::int[], $4::text[], $5::text[], $6::text[])
     RETURNING id`,
    [
      olaylar.map((o) => o.zaman.toISOString()), olaylar.map((o) => o.neden), olaylar.map((o) => o.kisiId),
      olaylar.map((o) => o.yontem), olaylar.map((o) => o.yol), olaylar.map((o) => o.ip),
    ],
  );
  return satirlar.length;
}

export function kisiRetOzetleri(db: Db, pencereSn: number, nedenler: readonly RetNedeni[]): Promise<KisiRetOzeti[]> {
  return db.sorgu<KisiRetOzeti>(
    `SELECT kisi_id AS "kisiId",
            count(DISTINCT (yontem, yol)) FILTER (WHERE neden <> 'kapsam')::int AS "farkliUc",
            (count(*) FILTER (WHERE neden = 'kapsam'))::int AS kapsam,
            ${zamanMetni('max(zaman)')} AS "sonRet"
       FROM guvenlik_red_olayi
      WHERE kisi_id IS NOT NULL AND neden = ANY($2::text[]) AND zaman > now() - make_interval(secs => $1)
      GROUP BY kisi_id`,
    [pencereSn, nedenler],
  );
}

export function cihazTaramaOzetleri(db: Db, pencereSn: number): Promise<CihazTaramaOzeti[]> {
  return db.sorgu<CihazTaramaOzeti>(
    `SELECT ip, count(DISTINCT yol)::int AS "farkliYol", ${zamanMetni('max(zaman)')} AS "sonRet"
       FROM guvenlik_red_olayi
      WHERE neden = 'adres-yok' AND kisi_id IS NULL AND ip IS NOT NULL AND zaman > now() - make_interval(secs => $1)
      GROUP BY ip`,
    [pencereSn],
  );
}

export async function eskiRetleriSil(db: Db, gun: number): Promise<number> {
  const satirlar = await db.sorgu('DELETE FROM guvenlik_red_olayi WHERE zaman < now() - make_interval(days => $1) RETURNING id', [gun]);
  return satirlar.length;
}

export interface RetListeSatiri { id: number; zaman: string; neden: RetNedeni; kisiId: number | null; yontem: string; yol: string; ip: string | null }
export interface RetSuzgeci { neden: RetNedeni | null; ara: string | null; kisiIdleri: number[] }

// Arama metni joker karakter taşımasın diye LIKE yerine konum aranır (giriş listesiyle aynı).
const RET_SUZGECI = `FROM guvenlik_red_olayi r
  WHERE ($1::text IS NULL OR r.neden = $1)
    AND ($2::text IS NULL OR strpos(lower(r.yol), lower($2)) > 0 OR strpos(lower(coalesce(r.ip, '')), lower($2)) > 0
      OR r.kisi_id = ANY($3::int[]))`;

export async function retSay(db: Db, s: RetSuzgeci): Promise<number> {
  const r = await db.tek<{ toplam: number }>(`SELECT count(*)::int AS toplam ${RET_SUZGECI}`, [s.neden, s.ara, s.kisiIdleri]);
  return r?.toplam ?? 0;
}

const RET_SIRALAMASI: SiralamaTanimi<'zaman'> = { sutunlar: { zaman: 'r.zaman' }, ikincil: 'r.id', varsayilan: { sutun: 'r.zaman', yon: 'azalan' } };
export function retSatirlari(db: Db, s: RetSuzgeci, siralama: SiralamaIstegi<'zaman'>, dilim: Dilim): Promise<RetListeSatiri[]> {
  return db.sorgu<RetListeSatiri>(
    `SELECT r.id::int AS id, ${zamanMetni('r.zaman')} AS zaman, r.neden, r.kisi_id AS "kisiId", r.yontem, r.yol, r.ip ${RET_SUZGECI}
      ORDER BY ${siralamaSql(RET_SIRALAMASI, siralama)} LIMIT $4 OFFSET $5`,
    [s.neden, s.ara, s.kisiIdleri, dilim.sinir, dilim.atla],
  );
}

// --- Otomatik engel (4119 a) ---------------------------------------------------------------------------------------------------
export interface EngelKaynaklari { etkin: Set<string>; sonEngel: Map<string, string> }

// Cihaz kurallarının etkin kaynakları ve her kaynağın son engel anı (başlangıç ya da kaldırma, hangisi yeniyse). Kaydet kipindeki
// kayıt da süresi boyunca etkindir: her tur yeni satır yazılmaz.
export async function cihazEngelKaynaklari(db: Db, kurallar: readonly string[], anahtar: (kural: string, ip: string) => string): Promise<EngelKaynaklari> {
  const satirlar = await db.sorgu<{ kural: string; ip: string; etkin: boolean; son: string }>(
    `SELECT kural, ip, bool_or(kaldirildi IS NULL AND bitis > now()) AS etkin,
            ${zamanMetni('max(greatest(basladi, coalesce(kaldirildi, basladi)))')} AS son
       FROM guvenlik_engeli
      WHERE kural = ANY($1::text[]) AND ip IS NOT NULL
      GROUP BY kural, ip`,
    [kurallar],
  );
  return {
    etkin: new Set(satirlar.filter((r) => r.etkin).map((r) => anahtar(r.kural, r.ip))),
    sonEngel: new Map(satirlar.map((r) => [anahtar(r.kural, r.ip), r.son])),
  };
}

// Kişi kuralının kaynakları: kişi ve süre (kısa ve uzun pencere ayrı kaynaktır). Etkinlik ve son an cihaz kuralındaki gibidir.
export async function kisiEngelKaynaklari(db: Db, kural: string, anahtar: (kisiId: number, sureSn: number) => string): Promise<EngelKaynaklari> {
  const satirlar = await db.sorgu<{ kisiId: number; sureSn: number; etkin: boolean; son: string }>(
    `SELECT kisi_id AS "kisiId", round(extract(epoch FROM bitis - basladi))::int AS "sureSn",
            bool_or(kaldirildi IS NULL AND bitis > now()) AS etkin,
            ${zamanMetni('max(greatest(basladi, coalesce(kaldirildi, basladi)))')} AS son
       FROM guvenlik_engeli
      WHERE kural = $1 AND kisi_id IS NOT NULL
      GROUP BY 1, 2`,
    [kural],
  );
  return {
    etkin: new Set(satirlar.filter((r) => r.etkin).map((r) => anahtar(r.kisiId, r.sureSn))),
    sonEngel: new Map(satirlar.map((r) => [anahtar(r.kisiId, r.sureSn), r.son])),
  };
}

export async function engelEkle(
  db: Db, e: { kural: string; kip: string; kapsam: string; ip: string | null; kisiId: number | null; sayi: number; sureSn: number },
): Promise<{ id: number; bitis: string }> {
  const r = await db.tek<{ id: number; bitis: string }>(
    `INSERT INTO guvenlik_engeli (kural, kip, kapsam, ip, kisi_id, sayi, basladi, bitis)
     VALUES ($1, $2, $3, $4, $5, $6, now(), now() + make_interval(secs => $7))
     RETURNING id::int AS id, ${zamanMetni('bitis')} AS bitis`,
    [e.kural, e.kip, e.kapsam, e.ip, e.kisiId, e.sayi, e.sureSn],
  );
  if (r === null) throw new Error('Engel yazılamadı.');
  return r;
}

// Kapının uyguladığı engeller: engelle kipinde, kaldırılmamış, süresi sürmekte olan cihaz engelleri.
export function uygulananCihazEngelleri(db: Db): Promise<{ id: number; ip: string; kapsam: 'tum' | 'giris'; bitis: string }[]> {
  return db.sorgu(
    `SELECT id::int AS id, ip, kapsam, ${zamanMetni('bitis')} AS bitis FROM guvenlik_engeli
      WHERE kip = 'engelle' AND kaldirildi IS NULL AND bitis > now() AND ip IS NOT NULL AND kapsam IN ('tum', 'giris')
        AND kural <> 'istek-siniri'`,
  );
}

// Uygulanan kişi engelleri (kural 3); istek sınırının kişi durdurması çekirdeğin kendi belleğindedir.
export function uygulananKisiEngelleri(db: Db): Promise<{ id: number; kisiId: number; bitis: string }[]> {
  return db.sorgu(
    `SELECT id::int AS id, kisi_id AS "kisiId", ${zamanMetni('bitis')} AS bitis FROM guvenlik_engeli
      WHERE kip = 'engelle' AND kaldirildi IS NULL AND bitis > now() AND kisi_id IS NOT NULL AND kapsam = 'kisi'
        AND kural <> 'istek-siniri'`,
  );
}

// Uygulanan toplu silme engelleri (kural 5a): çekirdek kişinin yalnız silme komutlarını durdurur.
export function uygulananIslemEngelleri(db: Db): Promise<{ id: number; kisiId: number; bitis: string }[]> {
  return db.sorgu(
    `SELECT id::int AS id, kisi_id AS "kisiId", ${zamanMetni('bitis')} AS bitis FROM guvenlik_engeli
      WHERE kip = 'engelle' AND kaldirildi IS NULL AND bitis > now() AND kisi_id IS NOT NULL AND kapsam = 'islem' AND kural = 'toplu-islem'`,
  );
}

export async function etkinEngelSay(db: Db): Promise<number> {
  const r = await db.tek<{ sayi: number }>(
    "SELECT count(*)::int AS sayi FROM guvenlik_engeli WHERE kip = 'engelle' AND kaldirildi IS NULL AND bitis > now()",
  );
  return r?.sayi ?? 0;
}

export interface EngelSatiri {
  id: number; kural: string; kip: 'kaydet' | 'engelle'; kapsam: string; ip: string | null; kisiId: number | null; sayi: number;
  basladi: string; bitis: string; durum: 'etkin' | 'bitti' | 'kaldirildi' | 'kayit'; kaldiranKisiId: number | null; kaldirildi: string | null;
}

const ENGEL_GORUNUM_SUZGECI = {
  etkin: "kip = 'engelle' AND kaldirildi IS NULL AND bitis > now()",
  hepsi: 'true',
} as const;

export async function engelSay(db: Db, gorunum: keyof typeof ENGEL_GORUNUM_SUZGECI): Promise<number> {
  const r = await db.tek<{ sayi: number }>(`SELECT count(*)::int AS sayi FROM guvenlik_engeli WHERE ${ENGEL_GORUNUM_SUZGECI[gorunum]}`);
  return r?.sayi ?? 0;
}

const ENGEL_SIRALAMASI: SiralamaTanimi<'basladi' | 'bitis'> = {
  sutunlar: { basladi: 'guvenlik_engeli.basladi', bitis: 'guvenlik_engeli.bitis' }, ikincil: 'guvenlik_engeli.id',
  varsayilan: { sutun: 'guvenlik_engeli.basladi', yon: 'azalan' },
};
export function engelSatirlari(db: Db, gorunum: keyof typeof ENGEL_GORUNUM_SUZGECI, siralama: SiralamaIstegi<'basladi' | 'bitis'>, dilim: Dilim): Promise<EngelSatiri[]> {
  return db.sorgu<EngelSatiri>(
    `SELECT id::int AS id, kural, kip, kapsam, ip, kisi_id AS "kisiId", sayi, ${zamanMetni('basladi')} AS basladi, ${zamanMetni('bitis')} AS bitis,
            CASE WHEN kip = 'kaydet' THEN 'kayit' WHEN kaldirildi IS NOT NULL THEN 'kaldirildi' WHEN bitis <= now() THEN 'bitti' ELSE 'etkin' END AS durum,
            kaldiran_kisi_id AS "kaldiranKisiId", ${zamanMetni('kaldirildi')} AS kaldirildi
       FROM guvenlik_engeli WHERE ${ENGEL_GORUNUM_SUZGECI[gorunum]}
      ORDER BY ${siralamaSql(ENGEL_SIRALAMASI, siralama)} LIMIT $1 OFFSET $2`,
    [dilim.sinir, dilim.atla],
  );
}

// Yalnız uygulanmakta olan engel kaldırılır; biten, kaldırılmış ya da kaydet kipindeki satır null döner (404).
export function engelKaldir(db: Db, id: number, kisiId: number): Promise<{ kural: string; ip: string | null; kisiId: number | null; kapsam: string } | null> {
  return db.tek(
    `UPDATE guvenlik_engeli SET kaldirildi = now(), kaldiran_kisi_id = $2
      WHERE id = $1 AND kip = 'engelle' AND kaldirildi IS NULL AND bitis > now()
      RETURNING kural, ip, kisi_id AS "kisiId", kapsam`,
    [id, kisiId],
  );
}

export async function eskiEngelleriSil(db: Db, gun: number): Promise<number> {
  return (await db.sorgu('DELETE FROM guvenlik_engeli WHERE bitis < now() - make_interval(days => $1) RETURNING id', [gun])).length;
}
