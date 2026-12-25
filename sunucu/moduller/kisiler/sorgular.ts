import type { Db } from '#cekirdek/db.ts';
import type { KisiAlanlari } from './kurallar.ts';
import { VEKIL_OKUMA_ISLEMI } from './vekalet/kurallar.ts';

// Sınırlı hesap (2158-1 a) bitiş gününden sonra kullanıcı değildir: giremez, oturumu yüklenmez. Bayraklı rol ona bütün işlemleri
// vermez; atama zaten reddedilir, bu ikinci kilittir. CURRENT_DATE tesis günüdür (veritabanı oturumu tesis dilimindedir).
const SINIRLI_GECERLI = "(k.hesap_turu = 'ic' OR k.sinirli_bitis >= CURRENT_DATE)";
const bayrakliRol = (a: string): string =>
  `${a}.hesap_turu = 'ic' AND EXISTS (SELECT 1 FROM kisi_rolu kr JOIN rol r ON r.id = kr.rol_id WHERE kr.kisi_id = ${a}.id AND r.yonetici)`;
const BAYRAKLI_ROL = bayrakliRol('k');

export interface GirisKaydi {
  id: number;
  parola_ozeti: string;
  pin_ozeti: string | null;
  pin_belirlenecek: boolean;
  bayrakli: boolean;
}

// FOR SHARE: süren bir parola ya da PIN değişimi ya da pasife alma commit olana dek giriş bekler ve sonra yeni özeti / pasifliği görür.
// Giriş aynı transaction'da oturumu yazar; kilit commit'e kadar tutulur, değişim de o girişin commit'ini bekler.
export function girisKaydiBul(db: Db, kullaniciAdi: string): Promise<GirisKaydi | null> {
  return db.tek<GirisKaydi>(
    `SELECT k.id, k.parola_ozeti, k.pin_ozeti, k.pin_belirlenecek,
            ${BAYRAKLI_ROL} AS bayrakli
       FROM kisi k
      WHERE k.kullanici_adi = $1 AND k.aktif AND k.parola_ozeti IS NOT NULL AND ${SINIRLI_GECERLI}
        FOR SHARE OF k`,
    [kullaniciAdi],
  );
}

export interface YetkiKaydi {
  id: number;
  ad: string;
  butun_islemler: boolean;
  islemler: unknown[];
  acilis_sayfasi: string | null;
  roller: string[];
  gorunum_rolleri: string[];
  sinirli_bitis: string | null;
  taahhut: boolean;
  vekalet_islemleri: string[];
}

// Oturumun açılışı kişinin "bundan önceki oturumlar geçersiz" zamanından eskiyse kişi yüklenmez. Koşul yalnız oturum
// verildiğinde eklenir: giriş (oturum henüz yok) bu sütunu hiç okumaz.
const GECERSIZ_ONCE_SARTI = ' AND (k.oturumlar_gecersiz_once IS NULL OR $4::timestamptz > k.oturumlar_gecersiz_once)';

// Kişiden alınan işlem (kart 3166) kişinin hiçbir yetki listesine girmez. Yetkiyi çözen her sorgu bu koşulu taşır; biri
// unutulursa kısıtlı kişi o yoldan yetkili görünür. Bütün yetkili rolde liste okunmaz, kısıt da etkisizdir.
const kisitsiz = (islemSutunu: string, a = 'k'): string =>
  `NOT EXISTS (SELECT 1 FROM kisi_islem_kisiti kk WHERE kk.kisi_id = ${a}.id AND kk.islem = ${islemSutunu})`;

// KIS-V2: işlemi kişinin KENDİ kaynağından (rol, kişiye verilen ek işlem ya da tam yetkili rol) taşıması; vekalet sayılmaz, zincir olmaz.
const kendiIslemiVar = (a: string, islem: string): string =>
  `((${bayrakliRol(a)}) OR ((EXISTS (SELECT 1 FROM kisi_rolu kr JOIN rol_islemi ri ON ri.rol_id = kr.rol_id WHERE kr.kisi_id = ${a}.id AND ri.islem = ${islem})
      OR EXISTS (SELECT 1 FROM kisi_islemi ki WHERE ki.kisi_id = ${a}.id AND ki.islem = ${islem})) AND ${kisitsiz(islem, a)}))`;

// Etkin vekalet (4415 a): iptal edilmemiş, bugün iki uç dahil aralıkta; veren bugün de etkin, girişli iç kullanıcı ve işlemi kendi
// kaynağından taşır (KIS-V2); vekil iç kullanıcıdır, devraldığı onayın okuma işlemini kendisi taşır (KIS-V4, VEKIL_OKUMA_ISLEMI) ve işlem ona kısıtlanmamıştır (KIS-V3). `v` vekalet, `vekil` vekilin kişi
// satırıdır; `bugun` tesis günü ifadesidir. Yetki çözümü, vekil listesi ve bildirim alıcıları bu tek koşulu kullanır.
const VEKIL_OKUMASI = `CASE v.islem ${Object.entries(VEKIL_OKUMA_ISLEMI).map(([islem, okuma]) => `WHEN '${islem}' THEN '${okuma}'`).join(' ')} END`;
export const ETKIN_VEKALET_KOSULU = (vekil: string, bugun: string): string =>
  `v.iptal_zamani IS NULL AND v.baslangic <= ${bugun} AND v.bitis >= ${bugun}
     AND ${vekil}.aktif AND ${vekil}.kullanici_adi IS NOT NULL AND ${vekil}.hesap_turu = 'ic' AND ${kendiIslemiVar(vekil, VEKIL_OKUMASI)}
     AND ${kisitsiz('v.islem', vekil)}
     AND EXISTS (SELECT 1 FROM kisi vr WHERE vr.id = v.veren_kisi_id AND vr.aktif AND vr.kullanici_adi IS NOT NULL AND vr.hesap_turu = 'ic'
                   AND ${kendiIslemiVar('vr', 'v.islem')})`;

// Pasif kişi ve giriş bilgisi olmayan kişi kullanıcı değildir.
// Vekalet (KIS-V1, KIS-V3): etkin vekalet vekile yalnız `vekaletEki`nde kendi onayının işlemlerini ekler, vekile kısıtlanmış olan hariç. Yalnız bu istek yetkisi
// sorgusu vekaleti okur (Risk k2): kişi listeleri, bildirim ve kademe seçenekleri vekaletsiz kalır. `bugun` yoksa tesis günüdür.
export function yetkiKaydiBul(
  db: Db, kisiId: number, oturumAcildi: string | null = null, vekaletEki: Readonly<Record<string, readonly string[]>> = {}, bugun: string | null = null,
): Promise<YetkiKaydi | null> {
  return db.tek<YetkiKaydi>(
    `SELECT k.id, k.ad, k.sinirli_bitis::text AS sinirli_bitis, k.gizlilik_taahhudu IS NOT NULL AS taahhut,
            ${BAYRAKLI_ROL} AS butun_islemler,
            -- Rollerin işlemleri ve kişiye verilen ek işlemler (kart #1233) birleşir; kişiden alınanlar (kart 3166) düşer.
            COALESCE((SELECT jsonb_agg(DISTINCT t.islem) FROM (
                        SELECT ri.islem FROM kisi_rolu kr JOIN rol_islemi ri ON ri.rol_id = kr.rol_id WHERE kr.kisi_id = k.id
                        UNION ALL
                        SELECT ki.islem FROM kisi_islemi ki WHERE ki.kisi_id = k.id) t
                       WHERE ${kisitsiz('t.islem')}), '[]'::jsonb) AS islemler,
            -- Açılış sayfası yalnız kişinin bütün rolleri aynı sayfayı söylüyorsa geçerlidir; boş ya da farklı olan ana sayfada bırakır.
            (SELECT CASE WHEN bool_and(r.acilis_sayfasi IS NOT NULL) AND count(DISTINCT r.acilis_sayfasi) = 1
                         THEN min(r.acilis_sayfasi) END
               FROM kisi_rolu kr JOIN rol r ON r.id = kr.rol_id
              WHERE kr.kisi_id = k.id) AS acilis_sayfasi,
            -- Rol kodları yalnız istemcinin varsayılan görünümü içindir (1390 a); yetki işlem listesindedir.
            ARRAY(SELECT r.kod FROM kisi_rolu kr JOIN rol r ON r.id = kr.rol_id WHERE kr.kisi_id = k.id ORDER BY r.kod) AS roller,
            ARRAY(SELECT DISTINCT COALESCE(r.gorunum_kodu, r.kod) AS kod FROM kisi_rolu kr JOIN rol r ON r.id = kr.rol_id WHERE kr.kisi_id = k.id ORDER BY kod) AS gorunum_rolleri,
            ARRAY(SELECT DISTINCT e.islem FROM jsonb_each($3::jsonb) o(onay, ekler) CROSS JOIN LATERAL jsonb_array_elements_text(o.ekler) e(islem)
                   WHERE ${kisitsiz('e.islem')}
                     AND EXISTS (SELECT 1 FROM kisi_vekaleti v WHERE v.vekil_kisi_id = k.id AND v.islem = o.onay AND ${ETKIN_VEKALET_KOSULU('k', 'COALESCE($2::date, CURRENT_DATE)')})
                   ORDER BY e.islem) AS vekalet_islemleri
       FROM kisi k
      WHERE k.id = $1 AND k.aktif AND k.kullanici_adi IS NOT NULL AND ${SINIRLI_GECERLI}${oturumAcildi === null ? '' : GECERSIZ_ONCE_SARTI}`,
    [kisiId, bugun, JSON.stringify(vekaletEki), ...(oturumAcildi === null ? [] : [oturumAcildi])],
  );
}

export interface RolSatiri {
  id: number;
  ad: string;
  yonetici: boolean;
}

export interface KisiSatiri {
  id: number;
  ad: string;
  aktif: boolean;
  giris_var: boolean;
  kullanici_adi: string | null;
  pin_var: boolean;
  sicil_no: string | null;
  gorev: string | null;
  roller: RolSatiri[];
  surum: number;
  ozluk_ik: boolean;
  ozluk_cikis_tarihi: string | null;
  cikis_gecti: boolean;
  sinirli_bitis: string | null;
  sinirli_sorumlu_id: number | null;
  taahhut: boolean;
}

// Parola ve PIN özeti hiçbir zaman seçilmez; yalnız var olup olmadığı döner. Kullanıcı adını kime göstereceğine servis karar verir.
export function kisiSatirlari(db: Db, kisiId?: number): Promise<KisiSatiri[]> {
  return db.sorgu<KisiSatiri>(
    `SELECT k.id, k.ad, k.aktif, k.kullanici_adi IS NOT NULL AS giris_var, k.kullanici_adi, k.pin_ozeti IS NOT NULL AS pin_var, k.sicil_no, k.gorev, k.surum,
            k.ozluk_ik, k.ozluk_cikis_tarihi::text AS ozluk_cikis_tarihi, COALESCE(k.ozluk_cikis_tarihi <= CURRENT_DATE, false) AS cikis_gecti,
            k.sinirli_bitis::text AS sinirli_bitis, k.sinirli_sorumlu_id, k.gizlilik_taahhudu IS NOT NULL AS taahhut,
            COALESCE((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'ad', r.ad, 'yonetici', r.yonetici) ORDER BY r.ad, r.id)
                        FROM kisi_rolu kr JOIN rol r ON r.id = kr.rol_id WHERE kr.kisi_id = k.id), '[]'::jsonb) AS roller
       FROM kisi k
      WHERE $1::int IS NULL OR k.id = $1
      ORDER BY k.ad, k.id`,
    [kisiId ?? null],
  );
}

// Pasif kişi sayılmaz: kaydı tamamlanmayan ama çalışmayan kişi iş değildir.
export async function eksikBilgiSayilari(db: Db): Promise<{ eksik: number; sicilsiz: number; gorevsiz: number }> {
  const satir = await db.tek<{ eksik: number; sicilsiz: number; gorevsiz: number }>(
    `SELECT count(*) FILTER (WHERE k.sicil_no IS NULL OR k.gorev IS NULL)::int AS eksik,
            count(*) FILTER (WHERE k.sicil_no IS NULL)::int AS sicilsiz,
            count(*) FILTER (WHERE k.gorev IS NULL)::int AS gorevsiz
       FROM kisi k
      WHERE k.aktif`,
  );
  if (satir === null) throw new Error('Toplama sorgusu satır döndürmedi.');
  return satir;
}

// Komutun ilk yazmasıdır: kişi satırını kilitler (aynı kişiye gelen ikinci komut bekler) ve sürümü artırır. Beklenen sürüm
// verilirse yalnız o sürümde yazar; satır dönmezse kayıt yok ya da sürüm eskidir (ayrımı `kisiVarMi`).
export async function surumuIlerlet(db: Db, kisiId: number, beklenen: number | null): Promise<boolean> {
  const satir = await db.tek(
    'UPDATE kisi SET surum = surum + 1 WHERE id = $1 AND ($2::int IS NULL OR surum = $2) RETURNING id',
    [kisiId, beklenen],
  );
  return satir !== null;
}

export function rolSatirlari(db: Db): Promise<RolSatiri[]> {
  return db.sorgu<RolSatiri>('SELECT id, ad, yonetici FROM rol ORDER BY ad, id');
}

export interface RolIslemSatiri extends RolSatiri {
  islemler: unknown[];
  yerlesik: boolean;
  acilis_sayfasi: string | null;
  baslangic_rol_id: number | null;
  surum: number;
}

export function rolIslemSatirlari(db: Db): Promise<RolIslemSatiri[]> {
  return db.sorgu<RolIslemSatiri>(
    `SELECT r.id, r.ad, r.yonetici, r.yerlesik, r.acilis_sayfasi, r.baslangic_rol_id, r.surum,
            COALESCE(jsonb_agg(ri.islem) FILTER (WHERE ri.islem IS NOT NULL), '[]'::jsonb) AS islemler
       FROM rol r LEFT JOIN rol_islemi ri ON ri.rol_id = r.id
      GROUP BY r.id
      ORDER BY r.ad, r.id`,
  );
}

// Rol "rol yönet" işlemini taşıyor mu (bayraklı rol ayrıca bütün işlemleri verir; o ayrı denetlenir).
export async function rolYetkiVerirMi(db: Db, rolId: number, islemler: readonly string[]): Promise<boolean> {
  const r = await db.tek<{ var: boolean }>('SELECT EXISTS (SELECT 1 FROM rol_islemi WHERE rol_id = $1 AND islem = ANY($2::text[])) AS var', [rolId, islemler]);
  return r?.var === true;
}

export function rolBul(db: Db, rolId: number): Promise<RolSatiri | null> {
  return db.tek<RolSatiri>('SELECT id, ad, yonetici FROM rol WHERE id = $1', [rolId]);
}

export async function kullaniciAdindanKisiNo(db: Db, kullaniciAdi: string): Promise<number | null> {
  return (await db.tek<{ id: number }>('SELECT id FROM kisi WHERE kullanici_adi = $1', [kullaniciAdi]))?.id ?? null;
}

export async function kisiGorevBul(db: Db, kisiId: number): Promise<string | null> {
  return (await db.tek<{ gorev: string | null }>('SELECT gorev FROM kisi WHERE id = $1', [kisiId]))?.gorev ?? null;
}

export function kisiGorevleriniBul(db: Db, idler: readonly number[]): Promise<{ id: number; gorev: string | null }[]> {
  return db.sorgu<{ id: number; gorev: string | null }>('SELECT id, gorev FROM kisi WHERE id = ANY($1::int[])', [idler]);
}

export async function rolNoKodundan(db: Db, kod: string): Promise<number | null> {
  return (await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))?.id ?? null;
}

export async function onekliKullaniciVarMi(db: Db, onek: string): Promise<boolean> {
  return (await db.tek('SELECT 1 AS var FROM kisi WHERE starts_with(kullanici_adi, $1) LIMIT 1', [onek])) !== null;
}

// Kullanıcı: aktif ve girişi olan kişi (yetkiKaydiBul ile aynı koşul).
export async function kisiKullaniciMi(db: Db, kisiId: number): Promise<boolean> {
  return (await db.tek('SELECT 1 AS var FROM kisi WHERE id = $1 AND aktif AND kullanici_adi IS NOT NULL', [kisiId])) !== null;
}

export async function kisiVarMi(db: Db, kisiId: number): Promise<boolean> {
  return (await db.tek('SELECT 1 AS var FROM kisi WHERE id = $1', [kisiId])) !== null;
}

export async function kisiBayrakliMi(db: Db, kisiId: number): Promise<boolean> {
  const satir = await db.tek<{ var: boolean }>(
    'SELECT EXISTS (SELECT 1 FROM kisi_rolu kr JOIN rol r ON r.id = kr.rol_id WHERE kr.kisi_id = $1 AND r.yonetici) AS var',
    [kisiId],
  );
  return satir?.var === true;
}

export async function rolVarMi(db: Db, kisiId: number, rolId: number): Promise<boolean> {
  return (await db.tek('SELECT 1 AS var FROM kisi_rolu WHERE kisi_id = $1 AND rol_id = $2', [kisiId, rolId])) !== null;
}

// Bayraklı rollerin satırları tutarlı sırayla kilitlenir: bayraklı rol alan iki komut sıraya girer, ikincisi
// birincinin sonucunu görür. Rol ataması (FOR KEY SHARE) bu kilitle çakışmaz.
export async function bayrakliRolleriKilitle(db: Db): Promise<void> {
  await db.sorgu('SELECT id FROM rol WHERE yonetici ORDER BY id FOR NO KEY UPDATE');
}

// Verilen (kişi, rol) bağı olmasaydı bayraklı rolü olan, girişi olan ve aktif kaç kişi kalırdı.
export async function bayrakliKalanSayisi(db: Db, kisiId: number, rolId: number): Promise<number> {
  const satir = await db.tek<{ sayi: number }>(
    `SELECT count(*)::int AS sayi
       FROM kisi k
      WHERE k.aktif AND k.kullanici_adi IS NOT NULL
        AND EXISTS (SELECT 1 FROM kisi_rolu kr JOIN rol r ON r.id = kr.rol_id
                     WHERE kr.kisi_id = k.id AND r.yonetici AND NOT (kr.kisi_id = $1 AND kr.rol_id = $2))`,
    [kisiId, rolId],
  );
  return satir?.sayi ?? 0;
}

export async function rolEkle(db: Db, kisiId: number, rolId: number): Promise<boolean> {
  const satir = await db.tek(
    'INSERT INTO kisi_rolu (kisi_id, rol_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING kisi_id',
    [kisiId, rolId],
  );
  return satir !== null;
}

// Silinen satır yoksa false: bağ kilit beklenirken başkası tarafından alınmıştır.
export async function rolSil(db: Db, kisiId: number, rolId: number): Promise<boolean> {
  const satir = await db.tek('DELETE FROM kisi_rolu WHERE kisi_id = $1 AND rol_id = $2 RETURNING kisi_id', [kisiId, rolId]);
  return satir !== null;
}

// "Girişi olan kişinin en az bir rolü" kuralı transaction sonunda denetlenir; burada hemen denetletilir ki
// ihlal bu komutun hatası olsun (aksi halde commit anında, iletisiz görünür).
export async function rolKuraliniHemenDenetle(db: Db): Promise<void> {
  await db.sorgu('SET CONSTRAINTS kisi_rolu_giris_rol_ister IMMEDIATE');
}

// Kişi ve rolü tek deyimde yazılır: rolsüz giriş hesabı hiçbir anda kalıcı olamaz.
export async function yoneticiEkle(db: Db, kisi: { ad: string; kullaniciAdi: string; parolaOzeti: string }): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `WITH hedef AS (SELECT id FROM rol WHERE kod = 'yonetici'),
          yeni AS (INSERT INTO kisi (ad, kullanici_adi, parola_ozeti) SELECT $1, $2, $3 FROM hedef RETURNING id),
          bag AS (INSERT INTO kisi_rolu (kisi_id, rol_id) SELECT yeni.id, hedef.id FROM yeni, hedef)
     SELECT id FROM yeni`,
    [kisi.ad, kisi.kullaniciAdi, kisi.parolaOzeti],
  );
  if (!satir) throw new Error('Yerleşik yönetici rolü bulunamadı (göçler uygulanmış mı?).');
  return satir.id;
}

export async function kisiYaz(db: Db, alanlar: KisiAlanlari): Promise<number> {
  const satir = await db.tek<{ id: number }>('INSERT INTO kisi (ad, sicil_no, gorev) VALUES ($1, $2, $3) RETURNING id', [
    alanlar.ad, alanlar.sicilNo, alanlar.gorev,
  ]);
  if (!satir) throw new Error('Kişi eklenemedi.');
  return satir.id;
}

export async function kisiGuncelle(db: Db, kisiId: number, alanlar: KisiAlanlari): Promise<boolean> {
  const satir = await db.tek('UPDATE kisi SET ad = $2, sicil_no = $3, gorev = $4 WHERE id = $1 RETURNING id', [
    kisiId, alanlar.ad, alanlar.sicilNo, alanlar.gorev,
  ]);
  return satir !== null;
}

// İK'dan gelen özlük alanları (1302 a) ve çıkış tarihi (1315); kişiyi İK'ya bağlı işaretler. Sürüm artar: açık formlar 409 alır.
export async function ozlukYaz(db: Db, kisiId: number, alanlar: KisiAlanlari, cikisTarihi: string | null): Promise<boolean> {
  const satir = await db.tek(
    `UPDATE kisi SET ad = $2, sicil_no = $3, gorev = $4, ozluk_ik = true, ozluk_cikis_tarihi = $5::date, surum = surum + 1
      WHERE id = $1 RETURNING id`,
    [kisiId, alanlar.ad, alanlar.sicilNo, alanlar.gorev, cikisTarihi],
  );
  return satir !== null;
}

// İK bağı kalkınca alanlar yeniden Kişiler'de düzenlenir; ad ve görev kalır. Sicil no İK'nındır ve tekildir: kart başka kişiye
// bağlanınca yeni kişiye gider, eski kişide kalırsa çakışırdı.
export async function ozlukBaginiSil(db: Db, kisiId: number): Promise<boolean> {
  const satir = await db.tek(
    'UPDATE kisi SET ozluk_ik = false, ozluk_cikis_tarihi = NULL, sicil_no = NULL, surum = surum + 1 WHERE id = $1 AND ozluk_ik RETURNING id', [kisiId],
  );
  return satir !== null;
}

// Çıkış tarihi bugün ya da önce olan aktif kişiler (tesis günü: oturum saat dilimi tesisindir).
export async function cikisiGelenKisiler(db: Db): Promise<number[]> {
  const satirlar = await db.sorgu<{ id: number }>(
    'SELECT id FROM kisi WHERE aktif AND ozluk_cikis_tarihi <= CURRENT_DATE ORDER BY id',
  );
  return satirlar.map((s) => s.id);
}

// Durum zaten istenen değerdeyse false: aynı anda gelen ikinci komut ilkinin sonucunu görür.
export async function aktifYaz(db: Db, kisiId: number, aktif: boolean): Promise<boolean> {
  const satir = await db.tek('UPDATE kisi SET aktif = $2 WHERE id = $1 AND aktif <> $2 RETURNING id', [kisiId, aktif]);
  return satir !== null;
}

// Verilen kişi dışında bayraklı rolü olan, girişi olan ve aktif kaç kişi var.
export async function bayrakliSayisiHaric(db: Db, haricKisiId: number): Promise<number> {
  const satir = await db.tek<{ sayi: number }>(
    `SELECT count(*)::int AS sayi
       FROM kisi k
      WHERE k.id <> $1 AND k.aktif AND k.kullanici_adi IS NOT NULL
        AND EXISTS (SELECT 1 FROM kisi_rolu kr JOIN rol r ON r.id = kr.rol_id WHERE kr.kisi_id = k.id AND r.yonetici)`,
    [haricKisiId],
  );
  return satir?.sayi ?? 0;
}

// Giriş bilgisi yalnız hiç yoksa yazılır: aynı kişiye aynı anda iki hesap açılamaz.
export async function hesapYaz(db: Db, kisiId: number, kullaniciAdi: string, parolaOzeti: string): Promise<boolean> {
  const satir = await db.tek(
    'UPDATE kisi SET kullanici_adi = $2, parola_ozeti = $3 WHERE id = $1 AND kullanici_adi IS NULL RETURNING id',
    [kisiId, kullaniciAdi, parolaOzeti],
  );
  return satir !== null;
}

export interface GirisBilgisi {
  kullanici_adi: string;
  parola_ozeti: string;
}

export function girisBilgisiBul(db: Db, kisiId: number): Promise<GirisBilgisi | null> {
  return db.tek<GirisBilgisi>(
    'SELECT kullanici_adi, parola_ozeti FROM kisi WHERE id = $1 AND kullanici_adi IS NOT NULL AND parola_ozeti IS NOT NULL',
    [kisiId],
  );
}

export interface PinBilgisi {
  pin_ozeti: string | null;
  parola_ozeti: string | null;
}

// Kendi PIN'ini değiştirme: giriş hesabı olan kişinin PIN ve parola özetleri.
export function pinBilgisiBul(db: Db, kisiId: number): Promise<PinBilgisi | null> {
  return db.tek<PinBilgisi>('SELECT pin_ozeti, parola_ozeti FROM kisi WHERE id = $1 AND kullanici_adi IS NOT NULL', [kisiId]);
}

export async function parolaYaz(db: Db, kisiId: number, parolaOzeti: string): Promise<boolean> {
  const satir = await db.tek('UPDATE kisi SET parola_ozeti = $2 WHERE id = $1 AND kullanici_adi IS NOT NULL RETURNING id', [kisiId, parolaOzeti]);
  return satir !== null;
}

export async function pinYaz(db: Db, kisiId: number, pinOzeti: string, belirlenecek: boolean): Promise<boolean> {
  const satir = await db.tek(
    'UPDATE kisi SET pin_ozeti = $2, pin_belirlenecek = $3 WHERE id = $1 AND kullanici_adi IS NOT NULL RETURNING id',
    [kisiId, pinOzeti, belirlenecek],
  );
  return satir !== null;
}

// Kişinin o ana kadar açılmış bütün oturumları geçersiz olur (kapatılmaz; kimlik çözümü zamanı karşılaştırır).
// clock_timestamp: transaction başlangıcı değil, satır kilitlendikten sonraki an; yoksa değişimden önce başlamış bir girişin
// oturumu (açılışı daha sonra) geçersiz sayılmaz.
export async function oturumlariGecersizKil(db: Db, kisiId: number): Promise<void> {
  await db.sorgu('UPDATE kisi SET oturumlar_gecersiz_once = clock_timestamp() WHERE id = $1', [kisiId]);
}

// Pasif kişi de döner: tarihçe kayıtlarında adı gerekir. Olmayan kimlik sonuçta yoktur.
export function kisiAdlariniBul(db: Db, idler: readonly number[]): Promise<{ id: number; ad: string }[]> {
  return db.sorgu<{ id: number; ad: string }>('SELECT id, ad FROM kisi WHERE id = ANY($1::int[])', [idler]);
}

// Pasif kişi de sıradadır: başka modülün listesindeki kaydı adının yerinde görünür.
export async function kisiAdSirasi(db: Db): Promise<number[]> {
  return (await db.sorgu<{ id: number }>('SELECT id FROM kisi ORDER BY ad COLLATE public.tr, id')).map((k) => k.id);
}

export interface KisiIslemSatiri {
  id: number;
  butun_islemler: boolean;
  islemler: unknown[];
}

// yetkiKaydiBul ile aynı kapsam (aktif ve girişli kişi), bütün kişiler için tek sorguda.
export function kisiIslemSatirlari(db: Db): Promise<KisiIslemSatiri[]> {
  return db.sorgu<KisiIslemSatiri>(
    `SELECT k.id,
            ${BAYRAKLI_ROL} AS butun_islemler,
            COALESCE((SELECT jsonb_agg(DISTINCT t.islem) FROM (
                        SELECT ri.islem FROM kisi_rolu kr JOIN rol_islemi ri ON ri.rol_id = kr.rol_id WHERE kr.kisi_id = k.id
                        UNION ALL
                        SELECT ki.islem FROM kisi_islemi ki WHERE ki.kisi_id = k.id) t
                       WHERE ${kisitsiz('t.islem')}), '[]'::jsonb) AS islemler
       FROM kisi k
      WHERE k.aktif AND k.kullanici_adi IS NOT NULL AND ${SINIRLI_GECERLI}`,
  );
}

export interface KisiRolIslemSatiri {
  id: number;
  butun_islemler: boolean;
  islemler: unknown[];
}

// kisiIslemSatirlari ile aynı kapsam, yalnız rolden gelen işlemler (kişiye verilen ek işlemler dışarıda). Kişi verilirse yalnız o kişi.
// Kişiden alınan işlem burada da yoktur: rolden çözülen yetki (Arkon rolü) kısıtı aşmamalı.
export function kisiRolIslemSatirlari(db: Db, kisiId?: number): Promise<KisiRolIslemSatiri[]> {
  return db.sorgu<KisiRolIslemSatiri>(
    `SELECT k.id,
            ${BAYRAKLI_ROL} AS butun_islemler,
            COALESCE((SELECT jsonb_agg(DISTINCT ri.islem) FROM kisi_rolu kr JOIN rol_islemi ri ON ri.rol_id = kr.rol_id
                       WHERE kr.kisi_id = k.id AND ${kisitsiz('ri.islem')}), '[]'::jsonb) AS islemler
       FROM kisi k
      WHERE k.aktif AND k.kullanici_adi IS NOT NULL AND ${SINIRLI_GECERLI} AND ($1::int IS NULL OR k.id = $1)`,
    [kisiId ?? null],
  );
}

export interface KisiEkIslemSatiri {
  id: number;
  ad: string;
  kullanici_adi: string;
  bayrakli: boolean;
  rol_islemleri: unknown[];
  ek_islemler: unknown[];
  alinan_islemler: unknown[];
}

// Ek işlem ekranı (kart #1233): yalnız kullanıcılar (aktif ve girişli); rolden gelen, kişiye verilen ve kişiden alınan işlemler ayrı.
// Rolden gelen burada kısıtsız okunur: ekran "rolde var, bu kişiden alındı" diyebilmek için ikisini de görmeli.
export function kisiEkIslemSatirlari(db: Db): Promise<KisiEkIslemSatiri[]> {
  return db.sorgu<KisiEkIslemSatiri>(
    `SELECT k.id, k.ad, k.kullanici_adi,
            EXISTS (SELECT 1 FROM kisi_rolu kr JOIN rol r ON r.id = kr.rol_id WHERE kr.kisi_id = k.id AND r.yonetici) AS bayrakli,
            COALESCE((SELECT jsonb_agg(DISTINCT ri.islem) FROM kisi_rolu kr JOIN rol_islemi ri ON ri.rol_id = kr.rol_id
                       WHERE kr.kisi_id = k.id), '[]'::jsonb) AS rol_islemleri,
            COALESCE((SELECT jsonb_agg(ki.islem ORDER BY ki.islem) FROM kisi_islemi ki WHERE ki.kisi_id = k.id), '[]'::jsonb) AS ek_islemler,
            COALESCE((SELECT jsonb_agg(kk.islem ORDER BY kk.islem) FROM kisi_islem_kisiti kk WHERE kk.kisi_id = k.id), '[]'::jsonb) AS alinan_islemler
       FROM kisi k
      WHERE k.aktif AND k.kullanici_adi IS NOT NULL
      ORDER BY k.ad, k.id`,
  );
}

// Kişiye ek işlem (kart #1233): komut hedef durumu söyler; satır varsa ekleme, yoksa silme sessizce geçer. Veren ve zaman ilk verilişindir.
export async function kisiIslemiEkle(db: Db, kisiId: number, islem: string, verenId: number): Promise<void> {
  await db.sorgu('INSERT INTO kisi_islemi (kisi_id, islem, veren_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [kisiId, islem, verenId]);
}

export async function kisiIslemiSil(db: Db, kisiId: number, islem: string): Promise<void> {
  await db.sorgu('DELETE FROM kisi_islemi WHERE kisi_id = $1 AND islem = $2', [kisiId, islem]);
}

// Kişiden işlem alma (kart 3166): komut hedef durumu söyler; satır varsa ekleme, yoksa silme sessizce geçer. Alan ve zaman ilk alınıştır.
export async function kisiKisitiEkle(db: Db, kisiId: number, islem: string, alanId: number): Promise<void> {
  await db.sorgu('INSERT INTO kisi_islem_kisiti (kisi_id, islem, alan_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [kisiId, islem, alanId]);
}

export async function kisiKisitiSil(db: Db, kisiId: number, islem: string): Promise<void> {
  await db.sorgu('DELETE FROM kisi_islem_kisiti WHERE kisi_id = $1 AND islem = $2', [kisiId, islem]);
}

// Kısıt yalnız rolden gelen işleme konur; kısıtın kendisi sayılmaz (konmuş kısıt ikinci kez sorulduğunda da "rolde var" denir).
export async function kisininRolundeIslemVarMi(db: Db, kisiId: number, islem: string): Promise<boolean> {
  const satir = await db.tek<{ var: boolean }>(
    'SELECT EXISTS (SELECT 1 FROM kisi_rolu kr JOIN rol_islemi ri ON ri.rol_id = kr.rol_id WHERE kr.kisi_id = $1 AND ri.islem = $2) AS var',
    [kisiId, islem],
  );
  return satir?.var === true;
}

// Ekrandan yetki düzenleme (kart #684): satır varsa ekleme, yoksa silme sessizce geçer; komut hedef durumu söyler.
export async function rolIslemiEkle(db: Db, rolId: number, islem: string): Promise<void> {
  await db.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [rolId, islem]);
}

export async function rolIslemiSil(db: Db, rolId: number, islem: string): Promise<void> {
  await db.sorgu('DELETE FROM rol_islemi WHERE rol_id = $1 AND islem = $2', [rolId, islem]);
}

// Etkin kişilerin seçim listesi (başka modüllerin kişi seçme alanı için): kimlik, ad, sicil no.
export function etkinKisiSecenekleri(db: Db): Promise<{ id: number; ad: string; sicilNo: string | null }[]> {
  return db.sorgu('SELECT id, ad, sicil_no AS "sicilNo" FROM kisi WHERE aktif ORDER BY ad, id');
}

export function rolKodSatirlari(db: Db): Promise<{ id: number; kod: string; ad: string }[]> {
  return db.sorgu('SELECT id, kod, ad FROM rol ORDER BY ad, id');
}

// Bütün roller bayrağıyla, ad sırasıyla.
export function rolBayrakSatirlari(db: Db): Promise<{ id: number; kod: string; ad: string; yonetici: boolean }[]> {
  return db.sorgu('SELECT id, kod, ad, yonetici FROM rol ORDER BY ad, id');
}

// Kişinin rolleri (kimlik, kod, bayrak), kimlik sırasıyla. Kişi yoksa ya da rolü yoksa boş dizi.
export function kisininRolSatirlari(db: Db, kisiId: number): Promise<{ id: number; kod: string; yonetici: boolean }[]> {
  return db.sorgu(
    'SELECT r.id, r.kod, r.yonetici FROM kisi_rolu kr JOIN rol r ON r.id = kr.rol_id WHERE kr.kisi_id = $1 ORDER BY r.id',
    [kisiId],
  );
}

// Rollerden birini taşıyan etkin ve girişli kişiler; bildirim alıcısı olabilecek kapsam kisiIslemSatirlari ile aynıdır.
export async function rollerdekiKisiSatirlari(db: Db, rolIdleri: readonly number[]): Promise<number[]> {
  const satirlar = await db.sorgu<{ id: number }>(
    `SELECT DISTINCT k.id FROM kisi k JOIN kisi_rolu kr ON kr.kisi_id = k.id
      WHERE kr.rol_id = ANY($1::int[]) AND k.aktif AND k.kullanici_adi IS NOT NULL AND ${SINIRLI_GECERLI} ORDER BY k.id`,
    [rolIdleri],
  );
  return satirlar.map((s) => s.id);
}

export interface KisiAramaSatiri {
  id: number;
  ad: string;
  sicilNo: string | null;
  gorev: string | null;
  aktif: boolean;
}

// Genel arama (kart #1236): metin adda, sicil no'da ya da görevde geçer. Sütun ve sorgu aynı Türkçe harf sadeleştirmesinden
// geçer (public.arama_sade, göç 20261029125000; ILIKE dil ayarına bağlıdır), ifade indeksi 20261029128000. Desenler çekirdekte
// sadeleşmiş ve kaçırılmış gelir. Sicil no'su tam tutan önce, sonra adı metinle başlayan, sonra aktif kişi, sonra ad sırası.
// Pasif kişi de bulunur: geçmiş kayıtlarda adı geçer.
export function kisiAra(db: Db, sade: string, icindeDeseni: string, basDeseni: string, sinir: number): Promise<KisiAramaSatiri[]> {
  return db.sorgu<KisiAramaSatiri>(
    `SELECT id, ad, sicil_no AS "sicilNo", gorev, aktif FROM kisi
      WHERE public.arama_sade(ad) LIKE $1 OR public.arama_sade(sicil_no) LIKE $1 OR public.arama_sade(gorev) LIKE $1
      ORDER BY (public.arama_sade(sicil_no) IS NOT DISTINCT FROM $2) DESC, (public.arama_sade(ad) LIKE $3) DESC, aktif DESC, ad, id
      LIMIT $4`,
    [icindeDeseni, sade, basDeseni, sinir],
  );
}

// Ortak seçici (kart #1320): genel aramayla aynı sadeleştirme ve indeks; boş metin bütün kişilerdir. Sicil no'su tam tutan önce,
// sonra ad sırası; bir fazlası okunur ki "daha var" bilinsin.
export function kisiSecimAra(
  db: Db, g: { sade: string; icindeDeseni: string; pasifler: boolean; sinir: number; atla: number },
): Promise<{ id: number; ad: string; sicilNo: string | null; aktif: boolean }[]> {
  return db.sorgu(
    `SELECT id, ad, sicil_no AS "sicilNo", aktif FROM kisi
      WHERE ($3::boolean OR aktif) AND ($2 = '' OR public.arama_sade(ad) LIKE $1 OR public.arama_sade(sicil_no) LIKE $1)
      ORDER BY (public.arama_sade(sicil_no) IS NOT DISTINCT FROM $2) DESC, ad, id LIMIT $4 OFFSET $5`,
    [g.icindeDeseni, g.sade, g.pasifler, g.sinir, g.atla],
  );
}

export interface IkRolSatiri extends RolSatiri {
  kod: string;
  islemler: unknown[];
}

// İK'nın hesap açarken seçebileceği rollerin süzülmesi için bütün roller işlemleriyle (1925 a).
export function ikRolSatirlari(db: Db): Promise<IkRolSatiri[]> {
  return db.sorgu<IkRolSatiri>(
    `SELECT r.id, r.kod, r.ad, r.yonetici,
            COALESCE(jsonb_agg(ri.islem) FILTER (WHERE ri.islem IS NOT NULL), '[]'::jsonb) AS islemler
       FROM rol r LEFT JOIN rol_islemi ri ON ri.rol_id = r.id
      GROUP BY r.id
      ORDER BY r.ad, r.id`,
  );
}

// Kökle başlayan kullanıcı adları (kök ve kök2, kök3...); boş aday bunların dışından seçilir.
export async function kokluKullaniciAdlari(db: Db, kok: string): Promise<Set<string>> {
  const satirlar = await db.sorgu<{ kullanici_adi: string }>(
    "SELECT kullanici_adi FROM kisi WHERE kullanici_adi LIKE $1 || '%' ESCAPE '\\'",
    [kok.slice(0, 36).replace(/[\\%_]/g, (h) => `\\${h}`)],
  );
  return new Set(satirlar.map((s) => s.kullanici_adi));
}

// Sınırlı hesap (kart 2158). Sorumlu: aktif, girişli, iç hesaplı başka kişi.
export async function sinirliSorumluUygunMu(db: Db, sorumluId: number): Promise<boolean> {
  const satir = await db.tek(
    "SELECT 1 FROM kisi k WHERE k.id = $1 AND k.aktif AND k.kullanici_adi IS NOT NULL AND k.hesap_turu = 'ic'",
    [sorumluId],
  );
  return satir !== null;
}

// Hesap sınırlı olur ya da bitişi ve sorumlusu değişir. Taahhüt yalnız iç hesaptan sınırlıya geçişte sıfırlanır.
export async function sinirliYaz(db: Db, kisiId: number, bitis: string, sorumluId: number): Promise<void> {
  await db.sorgu(
    `UPDATE kisi SET gizlilik_taahhudu = CASE WHEN hesap_turu = 'sinirli' THEN gizlilik_taahhudu END,
                     hesap_turu = 'sinirli', sinirli_bitis = $2::date, sinirli_sorumlu_id = $3
      WHERE id = $1`,
    [kisiId, bitis, sorumluId],
  );
}

export async function icHesapYaz(db: Db, kisiId: number): Promise<void> {
  await db.sorgu(
    "UPDATE kisi SET hesap_turu = 'ic', sinirli_bitis = NULL, sinirli_sorumlu_id = NULL, gizlilik_taahhudu = NULL WHERE id = $1",
    [kisiId],
  );
}

// Yalnız geçerli sınırlı hesapta ve ilk onayda yazar; ikinci onay ilk zamanı değiştirmez.
export async function gizlilikTaahhuduYaz(db: Db, kisiId: number): Promise<boolean> {
  const satir = await db.tek<{ yazildi: boolean }>(
    `UPDATE kisi k SET gizlilik_taahhudu = COALESCE(k.gizlilik_taahhudu, now())
      WHERE k.id = $1 AND k.hesap_turu = 'sinirli' AND ${SINIRLI_GECERLI}
      RETURNING true AS yazildi`,
    [kisiId],
  );
  return satir !== null;
}

// 2226-4 a: girişte eski maliyetli özet yenilenir. Yalnız özet sütunu değişir: oturumlar düşmez, değişiklik defterine satır girmez
// (_ozeti sütunu dışarıda). Satır başka bir girişçe kilitliyse beklenmez, atlanır (iki eşzamanlı giriş birbirini kilitlemesin);
// özet arada değişmişse yazılmaz.
export async function sirOzetiniYenile(db: Db, kisiId: number, alan: 'parola' | 'pin', eski: string, yeni: string): Promise<boolean> {
  const sutun = alan === 'pin' ? 'pin_ozeti' : 'parola_ozeti';
  const satirlar = await db.sorgu(
    `UPDATE kisi SET ${sutun} = $3
      WHERE id IN (SELECT id FROM kisi WHERE id = $1 AND ${sutun} = $2 FOR UPDATE SKIP LOCKED)
      RETURNING id`,
    [kisiId, eski, yeni],
  );
  return satirlar.length === 1;
}

// Sorumluluk matrisi (RACI, 3974 b).
export interface RaciFaaliyetSatiri {
  id: number; surec: string; ad: string; aciklama: string | null; sira: number; aktif: boolean; surum: number;
}
const RACI_FAALIYET_SUTUNLARI = 'id, surec, ad, aciklama, sira, aktif, surum';

export function raciFaaliyetleri(db: Db): Promise<RaciFaaliyetSatiri[]> {
  return db.sorgu<RaciFaaliyetSatiri>(`SELECT ${RACI_FAALIYET_SUTUNLARI} FROM raci_faaliyeti ORDER BY sira, ad, id`);
}

export function raciFaaliyetiEkle(db: Db, f: { surec: string; ad: string; aciklama: string | null; sira: number }): Promise<RaciFaaliyetSatiri | null> {
  return db.tek<RaciFaaliyetSatiri>(
    `INSERT INTO raci_faaliyeti (surec, ad, aciklama, sira) VALUES ($1, $2, $3, $4) RETURNING ${RACI_FAALIYET_SUTUNLARI}`,
    [f.surec, f.ad, f.aciklama, f.sira],
  );
}

export function raciFaaliyetiGuncelle(
  db: Db, id: number, surum: number, f: { surec: string; ad: string; aciklama: string | null; sira: number; aktif: boolean },
): Promise<RaciFaaliyetSatiri | null> {
  return db.tek<RaciFaaliyetSatiri>(
    `UPDATE raci_faaliyeti SET surec = $3, ad = $4, aciklama = $5, sira = $6, aktif = $7, surum = surum + 1
      WHERE id = $1 AND surum = $2 RETURNING ${RACI_FAALIYET_SUTUNLARI}`,
    [id, surum, f.surec, f.ad, f.aciklama, f.sira, f.aktif],
  );
}

export async function raciFaaliyetiVarMi(db: Db, id: number): Promise<boolean> {
  return (await db.tek('SELECT 1 AS var FROM raci_faaliyeti WHERE id = $1', [id])) !== null;
}

export async function raciSonSira(db: Db): Promise<number> {
  return (await db.tek<{ sira: number }>('SELECT COALESCE(max(sira), 0)::int AS sira FROM raci_faaliyeti'))?.sira ?? 0;
}

export interface RaciHucreSatiri {
  faaliyetId: number; rolId: number; harf: 'R' | 'A' | 'C' | 'I' | '-';
}

// Kapsam: ikisi de null tesis; biri dolu o kapsam.
export function raciHucreleri(db: Db, isMerkeziId: number | null, istasyonId: number | null): Promise<RaciHucreSatiri[]> {
  return db.sorgu<RaciHucreSatiri>(
    `SELECT faaliyet_id AS "faaliyetId", rol_id AS "rolId", harf FROM raci_hucresi
      WHERE is_merkezi_id IS NOT DISTINCT FROM $1 AND istasyon_id IS NOT DISTINCT FROM $2
      ORDER BY faaliyet_id, rol_id`,
    [isMerkeziId, istasyonId],
  );
}

export async function raciHucresiYaz(
  db: Db, h: { faaliyetId: number; rolId: number; isMerkeziId: number | null; istasyonId: number | null; harf: string; kisiId: number },
): Promise<void> {
  await db.sorgu(
    `INSERT INTO raci_hucresi (faaliyet_id, rol_id, is_merkezi_id, istasyon_id, harf, degistiren_kisi_id) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (faaliyet_id, rol_id, coalesce(is_merkezi_id, 0), coalesce(istasyon_id, 0))
     DO UPDATE SET harf = EXCLUDED.harf, degistiren_kisi_id = EXCLUDED.degistiren_kisi_id, degisme = now()`,
    [h.faaliyetId, h.rolId, h.isMerkeziId, h.istasyonId, h.harf, h.kisiId],
  );
}

export async function raciHucresiSil(db: Db, h: { faaliyetId: number; rolId: number; isMerkeziId: number | null; istasyonId: number | null }): Promise<void> {
  await db.sorgu(
    `DELETE FROM raci_hucresi WHERE faaliyet_id = $1 AND rol_id = $2
        AND is_merkezi_id IS NOT DISTINCT FROM $3 AND istasyon_id IS NOT DISTINCT FROM $4`,
    [h.faaliyetId, h.rolId, h.isMerkeziId, h.istasyonId],
  );
}

// Bayraklı (bütün işlemler) rol matriste sütun olmaz: yönetici sorumluluk değil, sistem rolüdür.
export function raciRolleri(db: Db): Promise<{ id: number; ad: string; kisiler: { id: number; ad: string }[] }[]> {
  return db.sorgu(
    `SELECT r.id, r.ad,
            COALESCE(jsonb_agg(jsonb_build_object('id', k.id, 'ad', k.ad) ORDER BY k.ad, k.id) FILTER (WHERE k.id IS NOT NULL), '[]'::jsonb) AS kisiler
       FROM rol r
       LEFT JOIN kisi_rolu kr ON kr.rol_id = r.id
       LEFT JOIN kisi k ON k.id = kr.kisi_id AND k.aktif
      WHERE NOT r.yonetici
      GROUP BY r.id
      ORDER BY r.ad, r.id`,
  );
}

export async function raciRolVarMi(db: Db, rolId: number): Promise<boolean> {
  return (await db.tek('SELECT 1 AS var FROM rol WHERE id = $1 AND NOT yonetici', [rolId])) !== null;
}
