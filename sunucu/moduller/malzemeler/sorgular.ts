import type { Db } from '#cekirdek/db.ts';
import type { Dilim } from '#cekirdek/liste.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import { aramaSade, icindeDeseni } from '#paylasilan/kayit-aramasi.ts';
import { GKK_VARSAYILAN_TURLER, LOGO_TUR_KARSILIGI_TURLERI, type ErpKoduSonucu } from '#paylasilan/sozlesme/malzemeler.ts';
import type {
  DemirbasOzelligi, DemirbasTeknikAlanlari, HizmetYonu, KatalogKartDurumu, KatalogMalzemeOzeti, KatalogTuru, LogoGonderimDurumu, LogoKarsilikCesidi, LogoKarsiligi,
} from '#paylasilan/sozlesme/malzemeler.ts';

/* ---------------- Malzeme Kataloğu (prototip) kartları ---------------- */

export interface KatalogKartiSatiri {
  no: number;
  kimlik: string;
  aktifOlmus: boolean;
  logoKayitNo: string | null;
  logoPasifDurumu: LogoPasifDurumu | null;
  stokKodu: string;
  onek: string;
  onayDurumu: KatalogKartDurumu;
  surum: number;
  gonderenKisiId: number | null;
  acanKisiId: number;
  tur: string;
  hizmetYonu: string | null;
  benzersizAnahtar: string | null;
  mukerrerGerekcesi: string | null;
  kayit: Record<string, unknown>;
  aciklamalar: [string | null, string | null, string | null];
}

// `guncelleme` yazan transaction'ın başladığı andır; transaction okumadan önce başlayıp sonra biterse kartın anı okuma
// anından eskidir. Değişenler bu yüzden 5 dakika geriden okunur (yazma transaction'ları saniyelerle sınırlı); fazlası
// yeniden gönderilir, eksik kalmaz.
const DEGISENLER = `($1::timestamptz IS NULL OR guncelleme > $1::timestamptz - interval '5 minutes')`;

// Sıra kart numarasıdır (değişmez, yeni kart sona eklenir): düzenleme sayfalar arasında kart kaydırmaz.
// Deneme işaretli kart (3395 madde 2) iptal gibi kayıtsız döner: istemci önbellekten düşürür. İşaretlemek kartın güncelleme anını
// değiştirmez; işaretli kart her okumada (değişenler okumasında da) gelir ki önbellekteki kopya da düşsün.
const LISTEDEKILER = `(${DEGISENLER} OR no = ANY($2::int[]))`;

export function katalogKartlari(
  db: Db, sonra: string | null, gizli: readonly number[], d: Dilim,
): Promise<{
  kimlik: string; no: number; kayit: Record<string, unknown> | null; surum: number; acanId: number; acilis: string; duzenleyenId: number; duzenleme: string;
  onayDurumu: string; gonderenId: number | null; onaylayanId: number | null; onaylama: string | null; damga: unknown;
}[]> {
  return db.sorgu(
    `SELECT kimlik, no, CASE WHEN onay_durumu = 'iptal' OR no = ANY($2::int[]) THEN NULL ELSE kayit END AS kayit, surum,
            acan_kisi_id AS "acanId", ${zamanMetni('acilma')} AS acilis, guncelleyen_kisi_id AS "duzenleyenId", ${zamanMetni('guncelleme')} AS duzenleme,
            onay_durumu AS "onayDurumu", gonderen_kisi_id AS "gonderenId", onaylayan_kisi_id AS "onaylayanId", ${zamanMetni('onaylama')} AS onaylama,
            kayit #> '{onay,onay}' AS damga
       FROM malzeme_katalog_karti WHERE ${LISTEDEKILER} ORDER BY no LIMIT $3 OFFSET $4`,
    [sonra, [...gizli], d.sinir, d.atla],
  );
}

export async function katalogKartSayisi(db: Db, sonra: string | null, gizli: readonly number[]): Promise<number> {
  const satir = await db.tek<{ sayi: number }>(`SELECT count(*)::int AS sayi FROM malzeme_katalog_karti WHERE ${LISTEDEKILER}`, [sonra, [...gizli]]);
  return satir?.sayi ?? 0;
}

export async function okumaAni(db: Db): Promise<string> {
  const satir = await db.tek<{ an: string }>(`SELECT ${zamanMetni('now()')} AS an`);
  return satir!.an;
}

export function katalogKartiKilitle(db: Db, kimlik: string): Promise<KatalogKartiSatiri | null> {
  return db.tek<KatalogKartiSatiri>(
    `SELECT no, kimlik, aktif_oldu AS "aktifOlmus", logo_kayit_no AS "logoKayitNo", logo_pasif_durumu AS "logoPasifDurumu", stok_kodu AS "stokKodu", onek, onay_durumu AS "onayDurumu", surum, gonderen_kisi_id AS "gonderenKisiId",
            acan_kisi_id AS "acanKisiId", tur, hizmet_yonu AS "hizmetYonu", benzersiz_anahtar AS "benzersizAnahtar",
            mukerrer_gerekcesi AS "mukerrerGerekcesi", kayit, ARRAY[aciklama_1, aciklama_2, aciklama_3] AS aciklamalar
       FROM malzeme_katalog_karti WHERE kimlik = $1 FOR UPDATE`,
    [kimlik],
  );
}

// Aynı anda topluca onaya gönderilen ve hâlâ onay bekleyen kartlar (`onay.talep.t` ortak).
export function onayGrubu(db: Db, gonderenKisiId: number, an: number): Promise<{ no: number; kimlik: string; stokKodu: string; ad: string | null }[]> {
  return db.sorgu(
    `SELECT no, kimlik, stok_kodu AS "stokKodu", kayit #>> '{com,ad}' AS ad FROM malzeme_katalog_karti
      WHERE onay_durumu = 'onayda' AND gonderen_kisi_id = $1 AND kayit #> '{onay,talep,t}' = to_jsonb($2::bigint) ORDER BY no`,
    [gonderenKisiId, an],
  );
}

export function katalogSiralari(db: Db): Promise<{ onek: string; sonSira: number }[]> {
  return db.sorgu<{ onek: string; sonSira: number }>('SELECT onek, son_sira AS "sonSira" FROM malzeme_katalog_kod_sirasi ORDER BY onek');
}

// Önek satırı yoksa açılır; satır kilidi aynı önekte eşzamanlı iki kartın aynı sırayı almasını önler.
export async function katalogSiraAl(db: Db, onek: string): Promise<number> {
  const satir = await db.tek<{ son_sira: number }>(
    `INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 1)
     ON CONFLICT (onek) DO UPDATE SET son_sira = malzeme_katalog_kod_sirasi.son_sira + 1
     RETURNING son_sira`,
    [onek],
  );
  return satir!.son_sira;
}

export function katalogAyniAnahtarli(db: Db, anahtarlar: readonly string[], haric: string): Promise<{ kimlik: string; stokKodu: string; kayit: Record<string, unknown>; anahtar: string }[]> {
  return db.sorgu(
    `SELECT kimlik, stok_kodu AS "stokKodu", kayit, benzersiz_anahtar AS anahtar FROM malzeme_katalog_karti
      WHERE benzersiz_anahtar = ANY($1::text[]) AND kimlik <> $2 AND onay_durumu IN ('taslak', 'onayda', 'aktif')
      ORDER BY stok_kodu`,
    [anahtarlar, haric],
  );
}

export interface KatalogKartiYazimi {
  kimlik: string;
  tur: string;
  hizmetYonu: string | null;
  benzersizAnahtar: string | null;
  // Ekranın türe göre kurduğu anahtar; çakışma alanı seçili türde benzersiz anahtar ondan ayrılır (MKK-16).
  varsayilanAnahtar: string | null;
  mukerrerGerekcesi: string | null;
  onayDurumu: string;
  kayit: Record<string, unknown>;
  kisiId: number;
  gonderenKisiId: number | null;
  onaylayanKisiId: number | null;
  onaylandi: boolean;
  dortGozsuz: boolean;
  // S4 b (#783): Logo'ya gitmiş kartın adı değişti; Logo güncellemesi kuyruğa girer (yalnız güncellemede okunur).
  logoAdGuncellemesi: boolean;
  // null: özet ağırlık taşımadı, kayıtlı değerler korunur (eklemede boş kalır).
  agirlik: { birimAgirlikKg: number | null; kaliteAdi: string | null; formAdi: string | null } | null;
  netAgirlikKg: number | null;
  tedarikciFirmaId: number | null;
  sahipFirmaId: number | null;
  olcuAletiId: number | null;
  // null: özet açıklama taşımadı, kayıtlı değerler korunur (eklemede boş kalır).
  aciklamalar: [string | null, string | null, string | null] | null;
  // 323 b: kartın alış birimi ve katsayısı her yazımda kayıttan yeniden yazılır; yoksa ikisi de boş.
  birimDonusumu: { alisBirimi: string; katsayi: string } | null;
  // 1247 d: yaz false ise kayıtlı ayar korunur; değer null türün varsayılanıdır.
  gkk: { yaz: boolean; deger: boolean | null };
}

// Stok kodu veritabanında türer; kart içindeki kod da aynı değere çekilir ki prototip listede aynısını görsün.
export async function katalogKartiEkle(db: Db, k: KatalogKartiYazimi, onek: string, sira: number): Promise<{ stokKodu: string; surum: number }> {
  const satir = await db.tek<{ stokKodu: string; surum: number }>(
    `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, benzersiz_anahtar, mukerrer_gerekcesi, onay_durumu, kayit,
                                        acan_kisi_id, gonderen_kisi_id, onaylayan_kisi_id, onaylama, dort_gozsuz_onay, guncelleyen_kisi_id, hizmet_yonu,
                                        varsayilan_anahtar, birim_agirlik_kg, kalite_adi, form_adi, net_agirlik_kg, tedarikci_firma_id,
                                        aciklama_1, aciklama_2, aciklama_3, alis_birimi, alis_katsayisi, olcu_aleti_id, gkk_gerekli, sahip_firma_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, CASE WHEN $12 THEN now() END, $13, $9, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25::numeric, $26, $27::boolean, $28)
     RETURNING stok_kodu AS "stokKodu", surum`,
    [k.kimlik, k.tur, onek, sira, k.benzersizAnahtar, k.mukerrerGerekcesi, k.onayDurumu, k.kayit, k.kisiId, k.gonderenKisiId,
      k.onaylayanKisiId, k.onaylandi, k.dortGozsuz, k.hizmetYonu, k.varsayilanAnahtar,
      k.agirlik?.birimAgirlikKg ?? null, k.agirlik?.kaliteAdi ?? null, k.agirlik?.formAdi ?? null, k.netAgirlikKg, k.tedarikciFirmaId,
      k.aciklamalar?.[0] ?? null, k.aciklamalar?.[1] ?? null, k.aciklamalar?.[2] ?? null, k.birimDonusumu?.alisBirimi ?? null, k.birimDonusumu?.katsayi ?? null,
      k.olcuAletiId, k.gkk.deger, k.sahipFirmaId],
  );
  await db.sorgu(
    `UPDATE malzeme_katalog_karti SET kayit = jsonb_set(kayit, '{com,kod}', to_jsonb(stok_kodu), true)
      WHERE kimlik = $1 AND jsonb_typeof(kayit -> 'com') = 'object'`,
    [k.kimlik],
  );
  return satir!;
}

// `yeniKod` verilirse (taslakta tür değişimi) tür, önek ve sıra birlikte yazılır; kart içindeki kod da yeni koda çekilir
// (türetilen sütun UPDATE içinde eski değerini taşıdığından yeni kod elle geçirilir).
export interface KatalogYeniKod { tur: string; onek: string; sira: number; stokKodu: string }

export async function katalogKartiGuncelle(db: Db, k: KatalogKartiYazimi, yeniKod: KatalogYeniKod | null): Promise<{ stokKodu: string; surum: number }> {
  const satir = await db.tek<{ stokKodu: string; surum: number }>(
    `UPDATE malzeme_katalog_karti
        SET benzersiz_anahtar = $2, mukerrer_gerekcesi = $3, onay_durumu = $4,
            tur = COALESCE($11::text, tur), onek = COALESCE($12::text, onek), sira_no = COALESCE($13::int, sira_no),
            kayit = CASE WHEN jsonb_typeof($5::jsonb -> 'com') = 'object' THEN jsonb_set($5::jsonb, '{com,kod}', to_jsonb(COALESCE($14::text, stok_kodu)), true) ELSE $5::jsonb END,
            gonderen_kisi_id = $6,
            onaylayan_kisi_id = CASE WHEN $7 THEN $8::int WHEN $4 IN ('taslak', 'onayda') THEN NULL ELSE onaylayan_kisi_id END,
            onaylama = CASE WHEN $7 THEN now() WHEN $4 IN ('taslak', 'onayda') THEN NULL ELSE onaylama END,
            dort_gozsuz_onay = CASE WHEN $7 THEN $9 ELSE dort_gozsuz_onay END,
            hizmet_yonu = $15, surum = surum + 1, guncelleyen_kisi_id = $10, guncelleme = now(),
            logo_guncelleme_durumu = CASE WHEN $16 THEN 'bekliyor' ELSE logo_guncelleme_durumu END,
            logo_guncelleme_hata = CASE WHEN $16 THEN NULL ELSE logo_guncelleme_hata END,
            logo_guncelleme_zamani = CASE WHEN $16 THEN now() ELSE logo_guncelleme_zamani END,
            varsayilan_anahtar = $17,
            birim_agirlik_kg = CASE WHEN $18 THEN $19::numeric ELSE birim_agirlik_kg END,
            kalite_adi = CASE WHEN $18 THEN $20::text ELSE kalite_adi END,
            form_adi = CASE WHEN $18 THEN $21::text ELSE form_adi END,
            net_agirlik_kg = $22, tedarikci_firma_id = $23,
            aciklama_1 = CASE WHEN $24 THEN $25::text ELSE aciklama_1 END,
            aciklama_2 = CASE WHEN $24 THEN $26::text ELSE aciklama_2 END,
            aciklama_3 = CASE WHEN $24 THEN $27::text ELSE aciklama_3 END,
            alis_birimi = $28, alis_katsayisi = $29::numeric, olcu_aleti_id = $30,
            gkk_gerekli = CASE WHEN $31 THEN $32::boolean ELSE gkk_gerekli END, sahip_firma_id = $33
      WHERE kimlik = $1
      RETURNING stok_kodu AS "stokKodu", surum`,
    [k.kimlik, k.benzersizAnahtar, k.mukerrerGerekcesi, k.onayDurumu, k.kayit, k.gonderenKisiId, k.onaylandi, k.onaylayanKisiId, k.dortGozsuz, k.kisiId,
      yeniKod?.tur ?? null, yeniKod?.onek ?? null, yeniKod?.sira ?? null, yeniKod?.stokKodu ?? null, k.hizmetYonu, k.logoAdGuncellemesi,
      k.varsayilanAnahtar, k.agirlik !== null, k.agirlik?.birimAgirlikKg ?? null, k.agirlik?.kaliteAdi ?? null, k.agirlik?.formAdi ?? null,
      k.netAgirlikKg, k.tedarikciFirmaId, k.aciklamalar !== null, k.aciklamalar?.[0] ?? null, k.aciklamalar?.[1] ?? null, k.aciklamalar?.[2] ?? null,
      k.birimDonusumu?.alisBirimi ?? null, k.birimDonusumu?.katsayi ?? null, k.olcuAletiId, k.gkk.yaz, k.gkk.deger, k.sahipFirmaId],
  );
  return satir!;
}

// MKK-16: çakışma alanları değişince türün kartlarının anahtarı yeniden kurulur. Sürüm artmaz: anahtar kartın içeriği değil, ayarın sonucudur.
export function katalogTurAnahtarKartlari(db: Db, tur: string): Promise<{ kimlik: string; stokKodu: string; kayit: Record<string, unknown>;
  varsayilanAnahtar: string | null; etkin: boolean; gerekceli: boolean }[]> {
  return db.sorgu(
    `SELECT kimlik, stok_kodu AS "stokKodu", kayit, varsayilan_anahtar AS "varsayilanAnahtar",
            onay_durumu IN ('taslak', 'onayda', 'aktif') AS etkin, mukerrer_gerekcesi IS NOT NULL AS gerekceli
       FROM malzeme_katalog_karti WHERE tur = $1 ORDER BY stok_kodu`,
    [tur],
  );
}
export async function katalogAnahtarlariYaz(db: Db, satirlar: readonly { kimlik: string; anahtar: string | null }[]): Promise<void> {
  if (!satirlar.length) return;
  // Önce boşaltılır: tekil dizin satır satır denetlenir; iki kartın anahtarı yer değiştirirken arada çakışma görünmesin.
  const kimlikler = satirlar.map((s) => s.kimlik);
  await db.sorgu(`UPDATE malzeme_katalog_karti SET benzersiz_anahtar = NULL WHERE kimlik = ANY($1::text[])`, [kimlikler]);
  await db.sorgu(
    `UPDATE malzeme_katalog_karti k SET benzersiz_anahtar = y.anahtar
       FROM unnest($1::text[], $2::text[]) AS y(kimlik, anahtar)
      WHERE k.kimlik = y.kimlik`,
    [kimlikler, satirlar.map((s) => s.anahtar)],
  );
}

// Silme denemesi: kartın kendi alt kayıtları (demirbaş teknik bilgisi) da silinir; başka modülün bağı yabancı anahtarla reddeder.
// Çağıran bunu kayıt noktasında koşar ve her durumda geri döner: kart iptal edilir, satır kalır (2114-3 a).
export async function katalogKartiSilmeyiDene(db: Db, kimlik: string): Promise<void> {
  await db.sorgu('DELETE FROM malzemeler_demirbas_ozellik WHERE kart_kimlik = $1', [kimlik]);
  await db.sorgu('DELETE FROM malzemeler_demirbas_teknik WHERE kart_kimlik = $1', [kimlik]);
  await db.sorgu('DELETE FROM malzeme_katalog_karti WHERE kimlik = $1', [kimlik]);
}

export async function katalogKartiIptal(db: Db, kimlik: string, kisiId: number): Promise<void> {
  await db.sorgu(
    `UPDATE malzeme_katalog_karti SET onay_durumu = 'iptal', surum = surum + 1, guncelleyen_kisi_id = $2, guncelleme = now() WHERE kimlik = $1`,
    [kimlik, kisiId],
  );
}

// Ad yalnız `kayit.com.ad` metin ise ve boş değilse vardır; `com` nesne değilse ya da ad metin değilse null.
export const KATALOG_AD = `CASE WHEN jsonb_typeof(kayit -> 'com') = 'object' AND jsonb_typeof(kayit -> 'com' -> 'ad') = 'string'
                         THEN NULLIF(btrim(kayit -> 'com' ->> 'ad'), '') END`;

// Arşiv (2114c): iptal kartlar. Silen ve silinme, iptal satırına son yazandır: iptal kart değiştirilemez (kurallar), son yazım silmedir.
export interface ArsivSatiri {
  kimlik: string;
  no: number;
  stokKodu: string;
  ad: string | null;
  tur: KatalogTuru;
  silenId: number;
  silinme: string;
  logoyaGitti: boolean;
  aktifOlmus: boolean;
}

const ARSIV_SUTUNLARI = `kimlik, no, stok_kodu AS "stokKodu", ${KATALOG_AD} AS ad, tur, guncelleyen_kisi_id AS "silenId",
       ${zamanMetni('guncelleme')} AS silinme, logo_kayit_no IS NOT NULL AS "logoyaGitti", aktif_oldu AS "aktifOlmus"`;

export function arsivKartlari(db: Db): Promise<ArsivSatiri[]> {
  return db.sorgu<ArsivSatiri>(`SELECT ${ARSIV_SUTUNLARI} FROM malzeme_katalog_karti WHERE onay_durumu = 'iptal' ORDER BY guncelleme DESC, no DESC`);
}

export function arsivKarti(db: Db, kimlik: string, kilitle: boolean): Promise<ArsivSatiri | null> {
  return db.tek<ArsivSatiri>(
    `SELECT ${ARSIV_SUTUNLARI} FROM malzeme_katalog_karti WHERE kimlik = $1 AND onay_durumu = 'iptal'${kilitle ? ' FOR UPDATE' : ''}`,
    [kimlik],
  );
}

export async function arsivdenGeriGetir(db: Db, kimlik: string, durum: 'taslak' | 'pasif', kisiId: number): Promise<void> {
  await db.sorgu(
    `UPDATE malzeme_katalog_karti SET onay_durumu = $2, surum = surum + 1, guncelleyen_kisi_id = $3, guncelleme = now()
      WHERE kimlik = $1 AND onay_durumu = 'iptal'`,
    [kimlik, durum, kisiId],
  );
}

// Birim ekranın yazdığı yerde durur: `kayit.com.birim` (her tür). Yalnız dolu metin birimdir; ekranın varsayılan birimi ('adet' vb.) uydurulmaz.
const KATALOG_BIRIM = `CASE WHEN jsonb_typeof(kayit -> 'com') = 'object' AND jsonb_typeof(kayit -> 'com' -> 'birim') = 'string'
                           THEN NULLIF(btrim(kayit -> 'com' ->> 'birim'), '') END`;

// Kategori (hizmette hizmet grubu) yalnız sarf, demirbaş ve hizmette, `kayit.g.kat` dolu metin ise; adı kategori listesinden (listede yoksa null).
const KATALOG_KATEGORI = `CASE WHEN k.tur IN ('sarf', 'demirbas', 'hizmet') AND jsonb_typeof(k.kayit -> 'g') = 'object' AND jsonb_typeof(k.kayit -> 'g' -> 'kat') = 'string'
                              THEN NULLIF(btrim(k.kayit -> 'g' ->> 'kat'), '') END`;
const OZET_SECIMI = `k.no AS id, k.kimlik, k.stok_kodu AS kod, k.tur, ${KATALOG_AD.replaceAll('kayit', 'k.kayit')} AS ad,
       k.onay_durumu AS "onayDurumu", ${KATALOG_BIRIM.replaceAll('kayit', 'k.kayit')} AS birim,
       ${KATALOG_KATEGORI} AS kategori, kt.ad AS "kategoriAdi", k.hizmet_yonu AS "hizmetYonu"
  FROM malzeme_katalog_karti k
  LEFT JOIN malzeme_kategorisi kt ON kt.tur = k.tur AND kt.kod = ${KATALOG_KATEGORI}`;
// Eski / ERP kodu ve tedarikçi kodu da aranır: katalog ekranının kendi araması bu alanlara bakar, üst arama ve seçiciler aynı kartı bulmalı.
const COM_METNI = (alan: string): string => `CASE WHEN jsonb_typeof(k.kayit -> 'com' -> '${alan}') = 'string' THEN k.kayit -> 'com' ->> '${alan}' END`;
// Kod ve ad Türkçe harfle sadeleşerek karşılaştırılır (1233): veritabanının dil ayarı (C.UTF-8) 'I'/'ı' eşlemez. İfadeler trigram
// indeksleriyle (göç 20261029133000) birebir aynıdır.
const SADE = (ifade: string): string => `public.arama_sade(${ifade})`;
// 3474-3: kartın "Eski / ERP kodu" alanı; boş metin yok sayılır.
const ERP_KODU = (t: string): string => `NULLIF(btrim(CASE WHEN jsonb_typeof(${t}.kayit -> 'com' -> 'eskiKod') = 'string' THEN ${t}.kayit -> 'com' ->> 'eskiKod' END), '')`;
const ARAMA_KOSULU = `k.onay_durumu <> 'iptal'
        AND ($1::text IS NULL OR ${SADE('k.stok_kodu')} LIKE $1 OR ${SADE(KATALOG_AD.replaceAll('kayit', 'k.kayit'))} LIKE $1 OR k.no = $2::int
             OR ${SADE(COM_METNI('eskiKod'))} LIKE $1 OR ${SADE(COM_METNI('tkod'))} LIKE $1
             OR ${SADE('malzeme_onceki_kodlar_metni(k.onceki_kodlar)')} LIKE $1)
        AND (cardinality($3::text[]) = 0 OR k.tur = ANY($3::text[]))
        AND (NOT $4::boolean OR k.onay_durumu = 'aktif')
        AND ($5::text IS NULL OR k.hizmet_yonu = $5) AND NOT (k.no = ANY($6::int[]))`;

// Kodlarından biri (stok, eski / ERP, tedarikçi, önceki) yazılanın aynısı olan kartlar; harf büyüklüğü ayırmaz. Stok kodu tektir, ötekiler
// birden çok kartta olabilir. Ada ve kart no'suna bakılmaz. Önce kodu içinde geçirenler trigram indeksleriyle bulunur, eşitlik onların içinde aranır.
export async function tamKodluKartlar(db: Db, kod: string): Promise<number[]> {
  return (await db.sorgu<{ no: number }>(
    `SELECT k.no FROM malzeme_katalog_karti k
      WHERE k.onay_durumu <> 'iptal'
        AND (${SADE('k.stok_kodu')} LIKE $2 OR ${SADE(COM_METNI('eskiKod'))} LIKE $2 OR ${SADE(COM_METNI('tkod'))} LIKE $2 OR ${SADE('malzeme_onceki_kodlar_metni(k.onceki_kodlar)')} LIKE $2)
        AND (${SADE('k.stok_kodu')} = $1 OR ${SADE(`btrim(${COM_METNI('eskiKod')})`)} = $1 OR ${SADE(`btrim(${COM_METNI('tkod')})`)} = $1
            OR EXISTS (SELECT 1 FROM unnest(k.onceki_kodlar) o WHERE ${SADE('o')} = $1))
      ORDER BY (${SADE('k.stok_kodu')} = $1) DESC, k.no`, [aramaSade(kod), icindeDeseni(kod)])).map((x) => x.no);
}

export async function yariMamulTipleri(db: Db): Promise<Map<number, string>> {
  const l = await db.sorgu<{ no: number; tip: string }>(
    `SELECT no, btrim(kayit -> 'g' ->> 'tip') AS tip FROM malzeme_katalog_karti
      WHERE tur = 'yarimamul' AND onay_durumu = 'aktif' AND jsonb_typeof(kayit -> 'g' -> 'tip') = 'string' AND btrim(kayit -> 'g' ->> 'tip') <> ''`);
  return new Map(l.map((x) => [x.no, x.tip]));
}

export function katalogMalzemeOzeti(db: Db, no: number): Promise<KatalogMalzemeOzeti | null> {
  return db.tek<KatalogMalzemeOzeti>(`SELECT ${OZET_SECIMI} WHERE k.no = $1`, [no]);
}

// 3215 c: hammadde kartının biçimi ve ölçüleri (kayit.form, kayit.dims); kesit çizimi için. Başka türde ya da biçim yoksa null.
export function hammaddeBicimOlcusu(db: Db, no: number): Promise<{ form: string; dims: unknown } | null> {
  return db.tek<{ form: string; dims: unknown }>(
    `SELECT kayit ->> 'form' AS form, kayit -> 'dims' AS dims FROM malzeme_katalog_karti
      WHERE no = $1 AND tur = 'hammadde' AND jsonb_typeof(kayit -> 'form') = 'string'`, [no]);
}

// 1247 d: istenen kartlardan giriş kalite kontrolü gereken (kartta yazılı değilse türün varsayılanı; kurallar.ts gkkGerekliMi ile aynı).
export async function gkkGerekenKartlar(db: Db, nolar: readonly number[]): Promise<number[]> {
  const varsayilan = GKK_VARSAYILAN_TURLER.map((t) => `'${t}'`).join(', ');
  return (await db.sorgu<{ no: number }>(
    `SELECT no FROM malzeme_katalog_karti WHERE no = ANY($1::int[]) AND COALESCE(gkk_gerekli, tur IN (${varsayilan}))`, [nolar])).map((r) => r.no);
}

// 2099-3 b: kartta "SKT takibi" işareti (`kayit.com.skt`, GKK gibi kartın kaydında). Yalnız true işaretlidir; yoksa ya da başka
// değerse takip yok. Hizmet ve demirbaş parti almaz, işaret onlarda sayılmaz.
export async function sktTakipliKartlar(db: Db, nolar: readonly number[]): Promise<number[]> {
  return (await db.sorgu<{ no: number }>(
    `SELECT no FROM malzeme_katalog_karti WHERE no = ANY($1::int[]) AND tur NOT IN ('hizmet', 'demirbas')
        AND jsonb_typeof(kayit -> 'com') = 'object' AND kayit -> 'com' -> 'skt' = 'true'::jsonb`, [nolar])).map((r) => r.no);
}

// 2099-6 a: Stok Merkezi'nin tür listeleri (kimyasal, kesici takım, aparat) kartları kategoriyle süzer. Silinmiş kart dışarıda.
export async function kategoriKartlari(db: Db, tur: string, kategori: string): Promise<number[]> {
  return (await db.sorgu<{ no: number }>(
    `SELECT k.no FROM malzeme_katalog_karti k WHERE k.tur = $1 AND ${KATALOG_KATEGORI} = $2 AND k.onay_durumu <> 'iptal' ORDER BY k.no`,
    [tur, kategori])).map((r) => r.no);
}

// 2099: tür listelerinin sütunları kartın türe özel alanlarıdır (`kayit.g`; kategori kodu `kat` hariç). Yalnız metin, sayı, mantık ve
// metin dizisi değer döner; nesne ve boş değer yazılmaz.
export async function kartAlanSatirlari(db: Db, nolar: readonly number[]): Promise<{ no: number; alanlar: Record<string, unknown> }[]> {
  return db.sorgu<{ no: number; alanlar: Record<string, unknown> }>(
    `SELECT k.no, COALESCE((SELECT jsonb_object_agg(e.key, e.value) FROM jsonb_each(k.kayit -> 'g') e
                             WHERE e.key <> 'kat' AND jsonb_typeof(e.value) IN ('string', 'number', 'boolean', 'array')), '{}'::jsonb) AS alanlar
       FROM malzeme_katalog_karti k WHERE k.no = ANY($1::int[]) AND jsonb_typeof(k.kayit -> 'g') = 'object'`, [nolar]);
}

// Silinmiş kart da sıradadır: başka modülün listesinde bağı duran kart kodunun yerinde görünür.
export async function malzemeKodSirasi(db: Db): Promise<number[]> {
  return (await db.sorgu<{ no: number }>('SELECT no FROM malzeme_katalog_karti ORDER BY stok_kodu COLLATE public.tr, no')).map((k) => k.no);
}

// "Kod ad" metninde geçen kartların numaraları. İptal ve deneme kartı da gelir, kart numarası aranmaz: bağlı kartın kodunu yazan liste
// gördüğü kodu bulmalı, görmediğiyle eşleşmemelidir.
export async function kodVeAdlaKartlar(db: Db, metin: string): Promise<number[]> {
  return (await db.sorgu<{ no: number }>(
    `SELECT k.no FROM malzeme_katalog_karti k WHERE ${SADE(`concat_ws(' ', k.stok_kodu, ${KATALOG_AD.replaceAll('kayit', 'k.kayit')})`)} LIKE $1`, [icindeDeseni(metin)],
  )).map((k) => k.no);
}

export function katalogMalzemeOzetleri(db: Db, nolar: number[]): Promise<KatalogMalzemeOzeti[]> {
  return db.sorgu<KatalogMalzemeOzeti>(`SELECT ${OZET_SECIMI} WHERE k.no = ANY($1::int[])`, [nolar]);
}

// CNC takım stoğu (163 b): kütüphane kimliği bağlı kartlar; iptal kart da döner (stoğu durur), durumu çağıran görür.
// null bütün bağlı kartlardır.
export function cncKimlikliKartlar(db: Db, kimlikler: readonly string[] | null): Promise<(KatalogMalzemeOzeti & { cncKimligi: string })[]> {
  return db.sorgu(`SELECT ${OZET_SECIMI.replace(' AS "hizmetYonu"', ' AS "hizmetYonu", k.cnc_kutuphane_kimligi AS "cncKimligi"')}
     WHERE k.cnc_kutuphane_kimligi IS NOT NULL AND ($1::text[] IS NULL OR k.cnc_kutuphane_kimligi = ANY($1::text[])) ORDER BY k.no`, [kimlikler]);
}

// Kimlik başka kartta bağlıysa oradan kalkar (tekil); null kartın bağını kaldırır. Kart yoksa ya da türü sarf ve demirbaş değilse
// satır dönmez. Önceki kart (bağı kalkan) döner.
export async function cncKimligiYaz(db: Db, no: number, kimlik: string | null): Promise<{ bagli: boolean; oncekiNo: number | null }> {
  const once = kimlik === null ? null : await db.tek<{ no: number }>(
    `UPDATE malzeme_katalog_karti SET cnc_kutuphane_kimligi = NULL WHERE cnc_kutuphane_kimligi = $1 AND no <> $2 RETURNING no`, [kimlik, no]);
  const bag = await db.tek<{ no: number }>(
    `UPDATE malzeme_katalog_karti SET cnc_kutuphane_kimligi = $2 WHERE no = $1 AND ($2::text IS NULL OR tur IN ('sarf', 'demirbas')) RETURNING no`, [no, kimlik]);
  return { bagli: bag !== null, oncekiNo: once?.no ?? null };
}

// Metin stok kodunda ya da adda (büyük-küçük ve Türkçe harf duyarsız) geçer; yalnız rakamsa kart no'su da eşleşir. Sıra: verilirse `once`
// kimlikleri başta, sonra stok kodu, no.
export async function katalogMalzemeAra(
  db: Db, g: { metin: string | null; turler: readonly string[]; yalnizAktif: boolean; hizmetYonu: string | null; gizli: readonly number[]; once?: readonly number[]; sinir: number; atla: number },
): Promise<{ satirlar: KatalogMalzemeOzeti[]; toplam: number }> {
  const desen = g.metin === null ? null : icindeDeseni(g.metin);
  const no = g.metin !== null && /^\d{1,9}$/.test(g.metin) ? Number(g.metin) : null;
  const p = [desen, no, g.turler, g.yalnizAktif, g.hizmetYonu, [...g.gizli]];
  const satirlar = await db.sorgu<KatalogMalzemeOzeti>(
    `SELECT ${OZET_SECIMI} WHERE ${ARAMA_KOSULU} ORDER BY ${g.once ? 'k.no = ANY($9::int[]) DESC, ' : ''}k.stok_kodu, k.no LIMIT $7 OFFSET $8`,
    [...p, g.sinir, g.atla, ...(g.once ? [[...g.once]] : [])]);
  const sayim = await db.tek<{ toplam: string }>(`SELECT count(*) AS toplam FROM malzeme_katalog_karti k WHERE ${ARAMA_KOSULU}`, p);
  return { satirlar, toplam: Number(sayim?.toplam ?? 0) };
}

export const aktifKartTurleri = async (db: Db, gizli: readonly number[]): Promise<string[]> =>
  (await db.sorgu<{ tur: string }>("SELECT DISTINCT tur FROM malzeme_katalog_karti WHERE onay_durumu = 'aktif' AND NOT (no = ANY($1::int[]))", [[...gizli]])).map((x) => x.tur);

// 4515 (2 a): Logo'dan alınmış, hiç aktif olmamış, onay bekleyen (taslak ya da onayda) kartlar; satış kalemine uyarıyla girer.
// Logo'ya CORE'dan giden kart aktif olduktan sonra gider; bu yüzden aktif olmamış ve Logo kaydı olan kart Logo'dan alınmıştır.
const LOGO_TASLAGI = `k.logo_kayit_no IS NOT NULL AND NOT k.aktif_oldu AND k.onay_durumu IN ('taslak', 'onayda')`;
// Reddedilen: onaydan taslağa çekilmiş (ret damgası var, gönderenin geri çekmesi değil; MLZ-5 a). Aramada çıkmaz.
const REDDEDILDI = `(k.onay_durumu = 'taslak' AND jsonb_typeof(k.kayit #> '{onay,red}') IS NOT DISTINCT FROM 'object'
                    AND (k.kayit #>> '{onay,red,geri}') IS DISTINCT FROM 'true')`;
export function logoTaslakKartlari(db: Db, nolar: readonly number[]): Promise<{ no: number; reddedildi: boolean }[]> {
  return db.sorgu(`SELECT k.no, ${REDDEDILDI} AS reddedildi FROM malzeme_katalog_karti k WHERE k.no = ANY($1::int[]) AND ${LOGO_TASLAGI}`, [[...nolar]]);
}
export function logoTaslakKartAra(
  db: Db, g: { metin: string; turler: readonly string[]; gizli: readonly number[]; sinir: number },
): Promise<KatalogMalzemeOzeti[]> {
  const no = /^\d{1,9}$/.test(g.metin) ? Number(g.metin) : null;
  return db.sorgu<KatalogMalzemeOzeti>(
    `SELECT ${OZET_SECIMI} WHERE ${ARAMA_KOSULU} AND ${LOGO_TASLAGI} AND NOT ${REDDEDILDI} ORDER BY k.stok_kodu, k.no LIMIT $7`,
    [icindeDeseni(g.metin), no, g.turler, false, null, [...g.gizli], g.sinir]);
}

// 4701 a: satın alma talebine bağlanan, hiç aktif olmamış kartlar. Logo taslağı ve onaya gönderilmiş hizmet kartı kaleme seçilir; öteki taslak
// seçilmez ama kaleme bağlıyken (onaydan geri çekildi, türü değişti) talep yine onayını bekler.
const ONAYDAKI_HIZMET = `k.tur = 'hizmet' AND NOT k.aktif_oldu AND k.onay_durumu = 'onayda'`;
export function onaysizKartlar(db: Db, nolar: readonly number[]): Promise<{ no: number; durum: 'bekliyor' | 'reddedildi' | 'taslak' }[]> {
  return db.sorgu(
    `SELECT k.no, CASE WHEN k.logo_kayit_no IS NULL AND k.tur <> 'hizmet' THEN 'taslak' WHEN ${REDDEDILDI} THEN 'reddedildi'
                       WHEN (${LOGO_TASLAGI}) OR (${ONAYDAKI_HIZMET}) THEN 'bekliyor' ELSE 'taslak' END AS durum
       FROM malzeme_katalog_karti k WHERE k.no = ANY($1::int[]) AND NOT k.aktif_oldu AND k.onay_durumu IN ('taslak', 'onayda')`, [[...nolar]]);
}
export function onayBekleyenKartAra(
  db: Db, g: { metin: string; turler: readonly string[]; hizmetYonu: string | null; gizli: readonly number[]; once: readonly number[]; sinir: number },
): Promise<KatalogMalzemeOzeti[]> {
  const no = /^\d{1,9}$/.test(g.metin) ? Number(g.metin) : null;
  return db.sorgu<KatalogMalzemeOzeti>(
    `SELECT ${OZET_SECIMI} WHERE ${ARAMA_KOSULU} AND ((${LOGO_TASLAGI}) OR (${ONAYDAKI_HIZMET})) AND NOT ${REDDEDILDI}
      ORDER BY k.no = ANY($8::int[]) DESC, k.stok_kodu, k.no LIMIT $7`,
    [icindeDeseni(g.metin), no, g.turler, false, g.hizmetYonu, [...g.gizli], g.sinir, [...g.once]]);
}

// Genel arama (1233 sözleşmesi): seçicilerle aynı koşul (trigram indeksi), sıra tam kod, kart no, koddan başlayan, yeniden eskiye.
// Desenler çağırandan kaçırılmış gelir. Taslak ve onaydaki kart da döner; iptal dönmez.
export function katalogKayitAra(
  db: Db, g: { q: string; sade: string; icindeDeseni: string; basDeseni: string; sinir: number }, gizli: readonly number[],
): Promise<KatalogMalzemeOzeti[]> {
  const no = /^\d{1,9}$/.test(g.q) ? Number(g.q) : null;
  return db.sorgu<KatalogMalzemeOzeti>(
    `SELECT ${OZET_SECIMI} WHERE ${ARAMA_KOSULU}
      ORDER BY (${SADE('k.stok_kodu')} = $7) DESC, (k.no IS NOT DISTINCT FROM $2::int) DESC, (${SADE('k.stok_kodu')} LIKE $8) DESC,
               k.guncelleme DESC, k.no DESC
      LIMIT $9`,
    [g.icindeDeseni, no, [], false, null, [...gizli], g.sade, g.basDeseni, g.sinir]);
}

// Kg fiyatı (satın alma) için kartın kalitesi ve formu `kayit`'tadır: hazır kalitede `grade`, özel kalitede `custom.kod` (yoksa `custom.ad`).
// Yalnız dolu metin alınır; hammadde dışı kartta kalite ve form yoktur, uydurulmaz.
export const KATALOG_METIN = (yol: string): string => `NULLIF(btrim(CASE WHEN jsonb_typeof(k.kayit #> '{${yol}}') = 'string' THEN k.kayit #>> '{${yol}}' END), '')`;
export const KATALOG_KALITE = `CASE WHEN k.kayit ->> 'grade' = '__ozel' THEN COALESCE(${KATALOG_METIN('custom,kod')}, ${KATALOG_METIN('custom,ad')})
                             ELSE ${KATALOG_METIN('grade')} END`;

export interface KatalogMaliyetSatiri {
  no: number; tur: string; kaliteKodu: string | null; kaliteAdi: string | null; aile: string | null; form: string | null; formAdi: string | null;
  stokBirimi: string | null; birimKg: number | null; netKg: number | null;
}

export function katalogMaliyetSatirlari(db: Db, nolar: number[]): Promise<KatalogMaliyetSatiri[]> {
  return db.sorgu<KatalogMaliyetSatiri>(
    `SELECT k.no, k.tur, CASE WHEN k.tur = 'hammadde' THEN ${KATALOG_KALITE} END AS "kaliteKodu",
            CASE WHEN k.tur = 'hammadde' THEN ${KATALOG_METIN('fam')} END AS aile,
            CASE WHEN k.tur = 'hammadde' THEN ${KATALOG_METIN('form')} END AS form,
            ${KATALOG_BIRIM.replaceAll('kayit', 'k.kayit')} AS "stokBirimi",
            k.kalite_adi AS "kaliteAdi", k.form_adi AS "formAdi", k.birim_agirlik_kg::float8 AS "birimKg",
            k.net_agirlik_kg::float8 AS "netKg"
       FROM malzeme_katalog_karti k WHERE k.no = ANY($1::int[])`, [nolar]);
}

// 2478: kartın kategori ağacındaki yeri; hammaddede aile, sarf, demirbaş ve hizmette `g.kat`. Öteki türlerde ve boşta kod null.
export function katalogKategoriSatirlari(db: Db, nolar: number[]): Promise<{ no: number; tur: string; kod: string | null }[]> {
  return db.sorgu(
    `SELECT k.no, k.tur, CASE WHEN k.tur = 'hammadde' THEN ${KATALOG_METIN('fam')} WHEN k.tur IN ('sarf', 'demirbas', 'hizmet') THEN ${KATALOG_METIN('g,kat')} END AS kod
       FROM malzeme_katalog_karti k WHERE k.no = ANY($1::int[])`, [nolar]);
}

export function kartSahipleri(db: Db, nolar: number[], kilitle: boolean): Promise<{ no: number; sahipFirmaId: number | null; tedarik: unknown }[]> {
  return db.sorgu(
    `SELECT no, sahip_firma_id AS "sahipFirmaId", kayit #> '{g,tedarik}' AS tedarik FROM malzeme_katalog_karti
      WHERE no = ANY($1::int[])${kilitle ? '' : ' AND sahip_firma_id IS NOT NULL'} ORDER BY no${kilitle ? ' FOR SHARE' : ''}`, [nolar]);
}
export const sahipliKartNolari = async (db: Db): Promise<number[]> =>
  (await db.sorgu<{ no: number }>('SELECT no FROM malzeme_katalog_karti WHERE sahip_firma_id IS NOT NULL ORDER BY no')).map((x) => x.no);
export const kartSecimleri = (db: Db, nolar: readonly number[]): Promise<{ no: number; sahipFirmaId: number | null; tedarik: unknown }[]> => db.sorgu(
  `SELECT no, sahip_firma_id AS "sahipFirmaId", kayit #> '{g,tedarik}' AS tedarik FROM malzeme_katalog_karti WHERE no = ANY($1::int[]) ORDER BY no`, [nolar]);
export const sahipFirmalar = async (db: Db): Promise<number[]> =>
  (await db.sorgu<{ id: number }>('SELECT DISTINCT sahip_firma_id AS id FROM malzeme_katalog_karti WHERE sahip_firma_id IS NOT NULL')).map((x) => x.id);

// 1104 a: satın almanın talep, teklif ve siparişte gösterdiği kart ayrıntısı. Değerler ekranın karta yazdığı metinlerdir; boş metin ve
// biçimi tutmayan değer null (dizi boş). İptal kart dönmez.
export interface KatalogSatinAlmaSatiri {
  no: number; tur: string; surum: number; kaliteAdi: string | null; formAdi: string | null; aciklamalar: string[];
  standartlar: string[]; tolerans: string | null; durum: string | null; yuzey: string | null; sertifikalar: string[];
  ureticiUrunKodu: string | null; mensei: string | null; gtip: string | null; enAzSiparis: string | null; tercihTedarikci: string | null; not: string | null;
  // 3706-2: hizmet, sarf ve demirbaş kartının türe özel alanları (kategori, çeşit, yön ...); ekran föyün satırlarını bundan kurar. Fiyat, tedarikçi,
  // not ve demirbaşın zimmet, seri ve konumu girmez. Diğer türde null.
  turKarti: { g: Record<string, unknown>; com: { ad: string | null; kod: string | null; birim: string | null; sertifika: string[] } } | null;
}
export const KATALOG_DIZI = (yol: string): string => `ARRAY(SELECT btrim(e) FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(k.kayit #> '{${yol}}') = 'array'
  THEN k.kayit #> '{${yol}}' ELSE '[]'::jsonb END) e WHERE btrim(e) <> '')`;
export function katalogSatinAlmaSatirlari(db: Db, nolar: number[]): Promise<KatalogSatinAlmaSatiri[]> {
  return db.sorgu<KatalogSatinAlmaSatiri>(
    `SELECT k.no, k.tur, k.surum,
            COALESCE(NULLIF(btrim(k.kalite_adi), ''), CASE WHEN k.tur = 'hammadde' THEN ${KATALOG_KALITE} END) AS "kaliteAdi",
            NULLIF(btrim(k.form_adi), '') AS "formAdi",
            ARRAY(SELECT a FROM unnest(ARRAY[k.aciklama_1, k.aciklama_2, k.aciklama_3]) a WHERE NULLIF(btrim(a), '') IS NOT NULL) AS aciklamalar,
            ARRAY(SELECT DISTINCT x FROM unnest(${KATALOG_DIZI('stds')} || ARRAY[${KATALOG_METIN('com,std')}]) x WHERE x IS NOT NULL ORDER BY x) AS standartlar,
            ${KATALOG_METIN('tol')} AS tolerans, ${KATALOG_METIN('opts,durum')} AS durum, ${KATALOG_METIN('opts,yuzey')} AS yuzey,
            ${KATALOG_DIZI('com,sertifika')} AS sertifikalar,
            ${KATALOG_METIN('g,urunKodu')} AS "ureticiUrunKodu", ${KATALOG_METIN('g,mensei')} AS mensei, ${KATALOG_METIN('g,gtip')} AS gtip,
            CASE WHEN jsonb_typeof(k.kayit #> '{com,moq}') = 'number' AND (k.kayit #>> '{com,moq}')::numeric > 0
                 THEN (k.kayit #>> '{com,moq}')::numeric::text END AS "enAzSiparis",
            ${KATALOG_METIN('com,ted')} AS "tercihTedarikci", ${KATALOG_METIN('com,not')} AS not,
            CASE WHEN k.tur IN ('hizmet', 'sarf', 'demirbas') THEN jsonb_build_object(
              'g', COALESCE(k.kayit -> 'g', '{}'::jsonb) - ARRAY['sorumlu', 'seri', 'konum', 'fatura', 'alis', 'garantiBitis', 'bakimAy', 'sonBakim', 'kalibrasyon', 'kalAy', 'sonKal', 'kalKurulus', 'periyodik', 'periyodikAy', 'tedarik', 'sahipId', 'sahipNedeni', 'depoYeri', 'siparisNoktasi']::text[],
              'com', jsonb_build_object('ad', k.kayit #>> '{com,ad}', 'kod', k.kayit #>> '{com,kod}', 'birim', k.kayit #>> '{com,birim}',
                                        'sertifika', to_jsonb(${KATALOG_DIZI('com,sertifika')}))) END AS "turKarti"
       FROM malzeme_katalog_karti k WHERE k.no = ANY($1::int[]) AND k.onay_durumu <> 'iptal'`, [nolar]);
}

// 3121: satın alma tablolarının kalite, durum, işlem ve ölçü sütunları. Ölçü metni kurallar.ts'te (`olcuMetni`) kurulur; form ve
// ölçüler olduğu gibi döner. Hammadde dışında ölçü kartın genel "Ölçü" alanıdır. İptal kart dönmez.
export interface KatalogOzellikSatiri {
  no: number; tur: string; kaliteAdi: string | null; durum: string | null; islemler: string[]; form: string | null; dims: unknown; olcuAlani: string | null;
}
export function katalogOzellikSatirlari(db: Db, nolar: number[]): Promise<KatalogOzellikSatiri[]> {
  return db.sorgu<KatalogOzellikSatiri>(
    `SELECT k.no, k.tur,
            COALESCE(NULLIF(btrim(k.kalite_adi), ''), CASE WHEN k.tur = 'hammadde' THEN ${KATALOG_KALITE} END) AS "kaliteAdi",
            ${KATALOG_METIN('opts,durum')} AS durum,
            ${KATALOG_DIZI('opts,islem')} || ARRAY(SELECT x FROM unnest(ARRAY[${KATALOG_METIN('opts,islem')}]) x WHERE x IS NOT NULL) AS islemler,
            ${KATALOG_METIN('form')} AS form, k.kayit -> 'dims' AS dims, ${KATALOG_METIN('g,olcu')} AS "olcuAlani"
       FROM malzeme_katalog_karti k WHERE k.no = ANY($1::int[]) AND k.onay_durumu <> 'iptal'`, [nolar]);
}

export interface KatalogResimSatiri { no: number; resimNo: string | null; revizyon: string | null }

// Teknik resim no ve revizyon yalnız yarı mamul ve mamulde anlamlıdır; başka türde kart null'larla döner.
export function katalogResimSatirlari(db: Db, nolar: number[]): Promise<KatalogResimSatiri[]> {
  return db.sorgu<KatalogResimSatiri>(
    `SELECT k.no, CASE WHEN k.tur IN ('mamul', 'yarimamul') THEN ${KATALOG_METIN('g,resim')} END AS "resimNo",
            CASE WHEN k.tur IN ('mamul', 'yarimamul') THEN ${KATALOG_METIN('g,rev')} END AS revizyon
       FROM malzeme_katalog_karti k WHERE k.no = ANY($1::int[])`, [nolar]);
}

export interface KullanilanKaliteSatiri { kaliteKodu: string; aile: string | null; form: string | null; kartSayisi: number }

// Aktif hammadde kartlarındaki kalite + form; kalitesi boş kart sayılmaz. Sıra: kalite, form (boş form sonda).
export function kullanilanKaliteSatirlari(db: Db): Promise<KullanilanKaliteSatiri[]> {
  return db.sorgu<KullanilanKaliteSatiri>(
    `SELECT kalite AS "kaliteKodu", min(aile) AS aile, form, count(*)::int AS "kartSayisi"
       FROM (SELECT ${KATALOG_KALITE} AS kalite, ${KATALOG_METIN('fam')} AS aile, ${KATALOG_METIN('form')} AS form
               FROM malzeme_katalog_karti k WHERE k.onay_durumu = 'aktif' AND k.tur = 'hammadde') x
      WHERE kalite IS NOT NULL
      GROUP BY kalite, form ORDER BY kalite, form NULLS LAST`);
}

// 1469 a: ham önerisinin stok listesi aktif hammadde kartlarıdır; ölçüler kartın `dims` nesnesinden olduğu gibi döner (sayıya çeviren okuyan).
// Formu istenenlerden olmayan ya da ölçü nesnesi olmayan kart dönmez. kalite null bütün kaliteler.
// 1480: aile ve kalite kodu (özel kalitede `__ozel`) ile özel kalitenin kartta yazılı yoğunluğu (`custom.p.ro`) da döner.
export interface HammaddeStokSatiri {
  no: number; kod: string; ad: string | null; kalite: string | null; form: string; olcu: Record<string, unknown>;
  aile: string | null; kaliteKodu: string | null; ozelYogunluk: number | null;
}
export function hammaddeStokSatirlari(db: Db, formlar: readonly string[], kalite: string | null): Promise<HammaddeStokSatiri[]> {
  return db.sorgu<HammaddeStokSatiri>(
    `SELECT no, kod, ad, kalite, form, olcu, aile, "kaliteKodu", "ozelYogunluk" FROM (
       SELECT k.no, k.stok_kodu AS kod, ${KATALOG_AD.replaceAll('kayit', 'k.kayit')} AS ad, ${KATALOG_KALITE} AS kalite,
              ${KATALOG_METIN('form')} AS form, k.kayit -> 'dims' AS olcu, ${KATALOG_METIN('fam')} AS aile, ${KATALOG_METIN('grade')} AS "kaliteKodu",
              CASE WHEN jsonb_typeof(k.kayit #> '{custom,p,ro}') = 'number' AND (k.kayit #>> '{custom,p,ro}')::float8 > 0
                   THEN (k.kayit #>> '{custom,p,ro}')::float8 END AS "ozelYogunluk"
         FROM malzeme_katalog_karti k
        WHERE k.onay_durumu = 'aktif' AND k.tur = 'hammadde' AND jsonb_typeof(k.kayit -> 'dims') = 'object') x
      WHERE form = ANY($1::text[]) AND ($2::text IS NULL OR kalite = $2) ORDER BY no`, [formlar, kalite]);
}

// 3321-2: rotadaki hammadde girdisinin kalitesi ve sınıfı (3D Atölyesi süre kartının varsayılan malzemesi). Yalnız aktif hammadde kartı;
// sınıf kartın `cls` alanıdır (eski kartta boş olabilir, okuyan Malzemeler kalite tablosundan bulur).
export interface HammaddeKaliteSatiri { no: number; kod: string; kalite: string | null; aile: string | null; sinif: string | null; kaliteKodu: string | null }
export function hammaddeKaliteSatirlari(db: Db, nolar: readonly number[]): Promise<HammaddeKaliteSatiri[]> {
  return db.sorgu<HammaddeKaliteSatiri>(
    `SELECT k.no, k.stok_kodu AS kod, ${KATALOG_KALITE} AS kalite, ${KATALOG_METIN('fam')} AS aile, ${KATALOG_METIN('cls')} AS sinif,
            ${KATALOG_METIN('grade')} AS "kaliteKodu"
       FROM malzeme_katalog_karti k
      WHERE k.no = ANY($1::int[]) AND k.onay_durumu = 'aktif' AND k.tur = 'hammadde' ORDER BY k.no`, [nolar]);
}

// 3437 a (dilim 3b-2): alternatif kart açmak için ana kartın kimliği ve kaydı.
export function kartKimlikVeKayit(db: Db, no: number): Promise<{ kimlik: string; tur: string; onayDurumu: string; onek: string; kayit: Record<string, unknown> } | null> {
  return db.tek(`SELECT kimlik, tur, onay_durumu AS "onayDurumu", onek, kayit FROM malzeme_katalog_karti WHERE no = $1`, [no]);
}
export async function kartNoKimlikle(db: Db, kimlik: string): Promise<number | null> {
  return (await db.tek<{ no: number }>('SELECT no FROM malzeme_katalog_karti WHERE kimlik = $1', [kimlik]))?.no ?? null;
}
export function katalogKartKaydiNoIle(db: Db, no: number): Promise<{ kayit: Record<string, unknown> } | null> {
  return db.tek<{ kayit: Record<string, unknown> }>(`SELECT kayit FROM malzeme_katalog_karti WHERE no = $1`, [no]);
}

export function operasyonluAktifKartKayitlari(db: Db): Promise<{ no: number; kisiId: number; kayit: Record<string, unknown> }[]> {
  return db.sorgu<{ no: number; kisiId: number; kayit: Record<string, unknown> }>(
    `SELECT no, COALESCE(gonderen_kisi_id, acan_kisi_id) AS "kisiId", kayit FROM malzeme_katalog_karti
      WHERE onay_durumu = 'aktif' AND tur IN ('mamul', 'yarimamul')
        AND jsonb_typeof(kayit->'ops') = 'array' AND jsonb_array_length(kayit->'ops') > 0
      ORDER BY no`,
  );
}

// Adı olmayan kart koduyla gelir (ad uydurulmaz, ama kart listeden düşmez).
export function katalogMalzemeAdlari(db: Db, nolar: number[]): Promise<{ id: number; ad: string }[]> {
  return db.sorgu<{ id: number; ad: string }>(
    `SELECT no AS id, COALESCE(${KATALOG_AD}, stok_kodu) AS ad FROM malzeme_katalog_karti WHERE no = ANY($1::int[])`,
    [nolar],
  );
}

export function katalogSablonlari(
  db: Db,
): Promise<{ kimlik: string; sablon: Record<string, unknown>; surum: number; kaydedenKisiId: number | null }[]> {
  return db.sorgu(`SELECT kimlik, sablon, surum, kaydeden_kisi_id AS "kaydedenKisiId" FROM malzeme_katalog_sablonu WHERE aktif ORDER BY guncelleme DESC, kimlik`);
}

export type SurumluYazmaSonucu = { surum: number } | 'yetkisiz' | 'cakisma';

// Kayıtlı şablonun üstüne yalnız kaydeden ya da onay yetkilisi yazar (koşul güncellemede, yarışta da tutar); kaydeden ilk yazandır, sonradan değişmez.
// Yazma, okunan sürüm kayıtlıyla aynıysa olur; kaldırılmış şablonun sürümü listede görünmediği için onun üstüne sürümsüz yazılır.
export async function katalogSablonuYaz(
  db: Db, kimlik: string, sablon: Record<string, unknown>, kisiId: number, onayYetkilisi: boolean, surum: number | null,
): Promise<SurumluYazmaSonucu> {
  const r = await db.sorgu<{ surum: number }>(
    `INSERT INTO malzeme_katalog_sablonu AS m (kimlik, sablon, aktif, guncelleyen_kisi_id, kaydeden_kisi_id) VALUES ($1, $2, true, $3, $3)
     ON CONFLICT (kimlik) DO UPDATE SET sablon = EXCLUDED.sablon, aktif = true, guncelleyen_kisi_id = EXCLUDED.guncelleyen_kisi_id, guncelleme = now(), surum = m.surum + 1
       WHERE ($4::boolean OR m.kaydeden_kisi_id = $3) AND (m.surum = $5::int OR ($5::int IS NULL AND NOT m.aktif))
     RETURNING surum`,
    [kimlik, sablon, kisiId, onayYetkilisi, surum],
  );
  if (r[0]) return { surum: r[0].surum };
  const k = await db.tek<{ kaydeden_kisi_id: number }>('SELECT kaydeden_kisi_id FROM malzeme_katalog_sablonu WHERE kimlik = $1', [kimlik]);
  return k && !onayYetkilisi && k.kaydeden_kisi_id !== kisiId ? 'yetkisiz' : 'cakisma';
}

export type SablonKaldirmaSonucu = 'kaldirildi' | 'yok' | 'yetkisiz';

export async function katalogSablonuKaldir(db: Db, kimlik: string, kisiId: number, onayYetkilisi: boolean): Promise<SablonKaldirmaSonucu> {
  const r = await db.sorgu<{ kimlik: string }>(
    `UPDATE malzeme_katalog_sablonu SET aktif = false, guncelleyen_kisi_id = $2, guncelleme = now(), surum = surum + 1
      WHERE kimlik = $1 AND aktif AND ($3::boolean OR kaydeden_kisi_id = $2) RETURNING kimlik`,
    [kimlik, kisiId, onayYetkilisi],
  );
  if (r.length > 0) return 'kaldirildi';
  const kayitli = await db.tek<{ kimlik: string }>('SELECT kimlik FROM malzeme_katalog_sablonu WHERE kimlik = $1 AND aktif', [kimlik]);
  return kayitli ? 'yetkisiz' : 'yok';
}

export function katalogAyarlari(db: Db): Promise<{ anahtar: string; deger: Record<string, unknown>; surum: number }[]> {
  return db.sorgu('SELECT anahtar, deger, surum FROM malzeme_katalog_ayari');
}

// Kaydın şimdiki sürümü (yoksa null); şablonda yalnız listede görünen (aktif) satır sayılır.
export async function katalogKayitSurumu(db: Db, tablo: 'ayar' | 'sablon', anahtar: string): Promise<number | null> {
  const r = tablo === 'ayar'
    ? await db.tek<{ surum: number }>('SELECT surum FROM malzeme_katalog_ayari WHERE anahtar = $1', [anahtar])
    : await db.tek<{ surum: number }>('SELECT surum FROM malzeme_katalog_sablonu WHERE kimlik = $1 AND aktif', [anahtar]);
  return r?.surum ?? null;
}

// İlk kayıt sürümsüz gelir; kayıtlı ayarın üstüne yalnız okunan sürümle yazılır.
export async function katalogAyariYaz(
  db: Db, anahtar: string, deger: Record<string, unknown>, kisiId: number, surum: number | null,
): Promise<{ surum: number } | 'cakisma'> {
  const r = await db.sorgu<{ surum: number }>(
    `INSERT INTO malzeme_katalog_ayari AS m (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, $2, $3)
     ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger, guncelleyen_kisi_id = EXCLUDED.guncelleyen_kisi_id, guncelleme = now(), surum = m.surum + 1
       WHERE m.surum = $4::int
     RETURNING surum`,
    [anahtar, deger, kisiId, surum],
  );
  return r[0] ? { surum: r[0].surum } : 'cakisma';
}

/* ---------------- Logo'ya gönderime hazırlık (kart #232) ---------------- */

export interface LogoKartSatiri {
  id: number;
  kod: string;
  ad: string | null;
  tur: KatalogTuru;
  hizmetYonu: HizmetYonu | null;
  birim: string | null;
  durum: LogoGonderimDurumu;
  hata: string | null;
  zaman: string | null;
  kayitNo: string | null;
  // Gönderilmemiş kartta o anki karşılık; gönderilmiş kartta Logo'ya giden (kartta yazılı) değer.
  logoKartTuru: string | null;
  logoBirimSeti: string | null;
  guncellemeDurumu: LogoGonderimDurumu | null;
  pasifDurumu: LogoPasifDurumu | null;
  pasifHata: string | null;
  pasifZamani: string | null;
  guncellemeHata: string | null;
  guncellemeZamani: string | null;
  aciklama1: string | null;
  aciklama2: string | null;
  aciklama3: string | null;
}

const LOGO_KART_ALANLARI = `k.no AS id, k.stok_kodu AS kod, ${KATALOG_AD.replaceAll('kayit', 'k.kayit')} AS ad, k.tur, k.hizmet_yonu AS "hizmetYonu",
       ${KATALOG_BIRIM.replaceAll('kayit', 'k.kayit')} AS birim, k.logo_gonderim_durumu AS durum, k.logo_hata AS hata,
       ${zamanMetni('k.logo_gonderim_zamani')} AS zaman, k.logo_kayit_no AS "kayitNo",
       CASE WHEN k.logo_gonderim_durumu = 'gonderildi' THEN k.logo_kart_turu ELSE kt.logo_degeri END AS "logoKartTuru",
       CASE WHEN k.logo_gonderim_durumu = 'gonderildi' THEN k.logo_birim_seti ELSE kb.logo_degeri END AS "logoBirimSeti",
       k.logo_guncelleme_durumu AS "guncellemeDurumu", k.logo_guncelleme_hata AS "guncellemeHata",
       ${zamanMetni('k.logo_guncelleme_zamani')} AS "guncellemeZamani", k.logo_pasif_durumu AS "pasifDurumu", k.logo_pasif_hata AS "pasifHata",
       ${zamanMetni('k.logo_pasif_zamani')} AS "pasifZamani", k.aciklama_1 AS aciklama1, k.aciklama_2 AS aciklama2, k.aciklama_3 AS aciklama3`;
const LOGO_KARSILIK_BAGI = `LEFT JOIN malzeme_logo_karsiligi kt ON kt.cesit = 'tur' AND kt.tmi_degeri = k.tur
  LEFT JOIN malzeme_logo_karsiligi kb ON kb.cesit = 'birim' AND kb.tmi_degeri = ${KATALOG_BIRIM.replaceAll('kayit', 'k.kayit')}`;

// Gönderim kuyruğu: bekleyen ve hatalı kartlar, en eski aktiflik önce (aktiflik zamanı yoksa açılış). Hizmet yalnız istenirse.
// Süzme sınırdan önce yapılır: gönderimi kapalı türdeki kartlar sınırı doldurup açık türdeki kartları bekletmesin.
export function logoKuyrugu(db: Db, sinir: number, malzemeDahil: boolean, hizmetYonleri: readonly string[]): Promise<LogoKartSatiri[]> {
  return db.sorgu<LogoKartSatiri>(
    `SELECT ${LOGO_KART_ALANLARI}
       FROM malzeme_katalog_karti k ${LOGO_KARSILIK_BAGI}
      WHERE k.logo_gonderim_durumu IN ('bekliyor', 'hata') AND k.onay_durumu <> 'iptal'
        AND (CASE WHEN k.tur = 'hizmet' THEN k.hizmet_yonu = ANY($3::text[]) ELSE $2::boolean END)
      ORDER BY COALESCE(k.onaylama, k.acilma), k.no
      LIMIT $1`,
    [sinir, malzemeDahil, hizmetYonleri],
  );
}

// Madde 6 ve TM3: verilen kimliklerden hizmet ya da ticari mal olan kartların stok kodları (reçete bileşeni olamazlar).
export async function katalogBilesenOlamayanKodlar(db: Db, kimlikler: readonly string[]): Promise<string[]> {
  if (kimlikler.length === 0) return [];
  return (await db.sorgu<{ kod: string }>(
    `SELECT stok_kodu AS kod FROM malzeme_katalog_karti WHERE kimlik = ANY($1::text[]) AND tur IN ('hizmet', 'ticari_mal') ORDER BY stok_kodu`, [kimlikler],
  )).map((r) => r.kod);
}

// Durum listesi: durumu olan kartlar, silinmiş olan yalnız Logo'da pasife alınmayı bekliyorsa (sıralama kuralı `kurallar.ts` `logoDurumSirasi`).
export function logoDurumluKartlar(db: Db): Promise<LogoKartSatiri[]> {
  return db.sorgu<LogoKartSatiri>(
    `SELECT ${LOGO_KART_ALANLARI}
       FROM malzeme_katalog_karti k ${LOGO_KARSILIK_BAGI}
      WHERE k.logo_gonderim_durumu IS NOT NULL AND (k.onay_durumu <> 'iptal' OR k.logo_pasif_durumu IN ('bekliyor', 'hata'))`,
  );
}

export function logoKartiKilitle(db: Db, no: number): Promise<{ durum: LogoGonderimDurumu | null; iptal: boolean; silenId: number } | null> {
  return db.tek<{ durum: LogoGonderimDurumu | null; iptal: boolean; silenId: number }>(
    `SELECT logo_gonderim_durumu AS durum, onay_durumu = 'iptal' AS iptal, guncelleyen_kisi_id AS "silenId"
       FROM malzeme_katalog_karti WHERE no = $1 FOR UPDATE`,
    [no],
  );
}

// Logo'ya giden tür ve birim karşılığı karta yazılır; tetikleyici sonradan değiştirilmesine izin vermez.
// 3474-3: kartın ERP kodu boşsa Logo'daki kod (stok kodu) yazılır; dolu alan ezilmez, aynı ERP kodlu başka kart varsa yazılmaz.
// Sürüm artmaz (gönderim alanları gibi): arka plandaki gönderim kartı açık tutan kullanıcının kaydını reddettirmesin; kullanıcının
// eski sürümle kaydı alanı yeniden boşaltırsa "Eksik ERP kodlarını doldur" yeniden yazar.
// `gonderilen` verilirse Logo'ya gerçekten giden değer yazılır (kuyruk okunduktan sonra karşılık değişmiş olabilir); verilmezse o anki karşılık.
export async function logoGonderildiYaz(
  db: Db, no: number, kayitNo: string, gonderilen?: { logoKartTuru: string | null; logoBirimSeti: string | null },
): Promise<void> {
  await db.sorgu(
    `UPDATE malzeme_katalog_karti k
        SET logo_gonderim_durumu = 'gonderildi', logo_kayit_no = $2, logo_gonderim_zamani = now(), logo_hata = NULL,
            kayit = CASE WHEN d.yaz THEN jsonb_set(k.kayit, '{com,eskiKod}', to_jsonb(k.stok_kodu), true) ELSE k.kayit END,
            logo_kart_turu = CASE WHEN $3::boolean THEN $4::text
              ELSE (SELECT logo_degeri FROM malzeme_logo_karsiligi WHERE cesit = 'tur' AND tmi_degeri = k.tur) END,
            logo_birim_seti = CASE WHEN $3::boolean THEN $5::text
              ELSE (SELECT logo_degeri FROM malzeme_logo_karsiligi WHERE cesit = 'birim' AND tmi_degeri = ${KATALOG_BIRIM.replaceAll('kayit', 'k.kayit')}) END
       FROM (SELECT ${ERP_KODU('y')} IS NULL AND jsonb_typeof(y.kayit -> 'com') = 'object' AND NOT EXISTS (
               SELECT 1 FROM malzeme_katalog_karti x
                WHERE x.no <> y.no AND x.onay_durumu <> 'iptal' AND upper(${ERP_KODU('x')}) = upper(y.stok_kodu)) AS yaz
               FROM malzeme_katalog_karti y WHERE y.no = $1) d
      WHERE k.no = $1`,
    [no, kayitNo, gonderilen !== undefined, gonderilen?.logoKartTuru ?? null, gonderilen?.logoBirimSeti ?? null],
  );
}

export async function logoHataYaz(db: Db, no: number, hata: string): Promise<void> {
  await db.sorgu(
    `UPDATE malzeme_katalog_karti SET logo_gonderim_durumu = 'hata', logo_gonderim_zamani = now(), logo_hata = $2 WHERE no = $1`,
    [no, hata],
  );
}

/* ---------------- Logo'da ad güncellemesi (kart #783, S4 b) ---------------- */

export interface LogoGuncellemeSatiri {
  no: number; stokKodu: string; ad: string | null; logoKayitNo: string; durum: 'bekliyor' | 'hata'; tur: KatalogTuru; hizmetYonu: HizmetYonu | null;
  aciklama1: string | null; aciklama2: string | null; aciklama3: string | null;
}

// Bekleyen ve hatalı güncellemeler, en eski istek ya da son deneme önce.
export function logoGuncellemeKuyrugu(db: Db, sinir: number): Promise<LogoGuncellemeSatiri[]> {
  return db.sorgu<LogoGuncellemeSatiri>(
    `SELECT no, stok_kodu AS "stokKodu", ${KATALOG_AD} AS ad, logo_kayit_no AS "logoKayitNo", logo_guncelleme_durumu AS durum,
            tur, hizmet_yonu AS "hizmetYonu", aciklama_1 AS aciklama1, aciklama_2 AS aciklama2, aciklama_3 AS aciklama3
       FROM malzeme_katalog_karti
      WHERE logo_guncelleme_durumu IN ('bekliyor', 'hata')
      ORDER BY logo_guncelleme_zamani, no
      LIMIT $1`,
    [sinir],
  );
}

// 3632: elle gönderim, kartın değerini değiştirmeden mevcut ad güncellemesi kuyruğuna girer; kuyruğu Logo işi okur. Sürüm artmaz (kart içeriği değişmedi);
// yalnız okunan sürümle eşleşen, Logo'ya gitmiş ve iptal olmayan kart girer.
export async function logoGuncellemeIste(db: Db, kimlik: string, surum: number): Promise<{ no: number } | null> {
  return db.tek(
    `UPDATE malzeme_katalog_karti
        SET logo_guncelleme_durumu = 'bekliyor', logo_guncelleme_hata = NULL, logo_guncelleme_zamani = now()
      WHERE kimlik = $1 AND surum = $2 AND logo_kayit_no IS NOT NULL AND onay_durumu = 'aktif' AND logo_guncelleme_durumu IS DISTINCT FROM 'bekliyor'
      RETURNING no`,
    [kimlik, surum],
  );
}

export function logoGuncellemeKilitle(db: Db, no: number): Promise<{
  durum: LogoGonderimDurumu | null; ad: string | null; aciklama1: string | null; aciklama2: string | null; aciklama3: string | null;
} | null> {
  return db.tek(
    `SELECT logo_guncelleme_durumu AS durum, ${KATALOG_AD} AS ad, aciklama_1 AS aciklama1, aciklama_2 AS aciklama2, aciklama_3 AS aciklama3
       FROM malzeme_katalog_karti WHERE no = $1 FOR UPDATE`,
    [no],
  );
}

export async function logoGuncellemeSonucuYaz(db: Db, no: number, durum: 'gonderildi' | 'hata', hata: string | null): Promise<void> {
  await db.sorgu(
    `UPDATE malzeme_katalog_karti SET logo_guncelleme_durumu = $2, logo_guncelleme_hata = $3, logo_guncelleme_zamani = now() WHERE no = $1`,
    [no, durum, hata],
  );
}

/* ---------------- Logo'da pasife alma (2114b, 2114-7, ADR 0017 eki 8) ---------------- */

// tamam: Logo'da kullanım dışı (kart Logo'da durur, kayıt numarası kalır).
export type LogoPasifDurumu = 'bekliyor' | 'hata' | 'reddedildi' | 'tamam';

// İstek: kart pasife alınır (iptal kart iptal kalır: gönderim yarışında Logo'da açılmış silinmiş kart). Önceki ret metni silinir.
export async function logoPasifIste(db: Db, no: number, kisiId: number): Promise<void> {
  await db.sorgu(
    `UPDATE malzeme_katalog_karti
        SET logo_pasif_durumu = 'bekliyor', logo_pasif_hata = NULL, logo_pasif_zamani = now(), logo_pasif_kisi_id = $2,
            onay_durumu = CASE WHEN onay_durumu = 'iptal' THEN 'iptal' ELSE 'pasif' END,
            surum = surum + 1, guncelleyen_kisi_id = CASE WHEN onay_durumu = 'iptal' THEN guncelleyen_kisi_id ELSE $2 END,
            guncelleme = CASE WHEN onay_durumu = 'iptal' THEN guncelleme ELSE now() END
      WHERE no = $1`,
    [no, kisiId],
  );
}

export interface LogoPasifSatiri {
  no: number; stokKodu: string; logoKayitNo: string; tur: KatalogTuru; hizmetYonu: HizmetYonu | null; durum: 'bekliyor' | 'hata';
}

// Bekleyen ve hatalı istekler, en eski istek ya da son deneme önce.
export function logoPasifKuyrugu(db: Db, sinir: number): Promise<LogoPasifSatiri[]> {
  return db.sorgu<LogoPasifSatiri>(
    `SELECT no, stok_kodu AS "stokKodu", logo_kayit_no AS "logoKayitNo", tur, hizmet_yonu AS "hizmetYonu", logo_pasif_durumu AS durum
       FROM malzeme_katalog_karti
      WHERE logo_pasif_durumu IN ('bekliyor', 'hata')
      ORDER BY logo_pasif_zamani, no
      LIMIT $1`,
    [sinir],
  );
}

export function logoPasifKilitle(db: Db, no: number): Promise<{ durum: LogoPasifDurumu | null } | null> {
  return db.tek<{ durum: LogoPasifDurumu | null }>('SELECT logo_pasif_durumu AS durum FROM malzeme_katalog_karti WHERE no = $1 FOR UPDATE', [no]);
}

// Logo kullanım dışı bıraktı: kart iptal (Arşiv; silen, isteyen kişidir). Logo alanları kalır: kart Logo'da durur.
export async function logodaPasifYaz(db: Db, no: number): Promise<void> {
  await db.sorgu(
    `UPDATE malzeme_katalog_karti
        SET onay_durumu = 'iptal', surum = surum + 1, guncelleyen_kisi_id = logo_pasif_kisi_id, guncelleme = now(),
            logo_pasif_durumu = 'tamam', logo_pasif_hata = NULL, logo_pasif_zamani = now()
      WHERE no = $1`,
    [no],
  );
}

export async function logoPasifHataYaz(db: Db, no: number, durum: 'hata' | 'reddedildi', hata: string): Promise<void> {
  await db.sorgu(
    'UPDATE malzeme_katalog_karti SET logo_pasif_durumu = $2, logo_pasif_hata = $3, logo_pasif_zamani = now() WHERE no = $1',
    [no, durum, hata],
  );
}

// Tür karşılığı olan beş türün satırı (karşılığı yazılmamışsa boş; hizmet yok) ve kartlarda geçen ya da karşılığı yazılmış birimler.
export function logoKarsiliklari(db: Db): Promise<LogoKarsiligi[]> {
  return db.sorgu<LogoKarsiligi>(
    `WITH degerler AS (
       SELECT 'tur' AS cesit, t AS tmi_degeri FROM unnest($1::text[]) AS t
       UNION SELECT 'birim', ${KATALOG_BIRIM} FROM malzeme_katalog_karti WHERE onay_durumu <> 'iptal' AND ${KATALOG_BIRIM} IS NOT NULL
       UNION SELECT cesit, tmi_degeri FROM malzeme_logo_karsiligi
     )
     SELECT d.cesit, d.tmi_degeri AS "tmiDegeri", m.logo_degeri AS "logoDegeri"
       FROM degerler d LEFT JOIN malzeme_logo_karsiligi m USING (cesit, tmi_degeri)
      ORDER BY d.cesit DESC, array_position($1::text[], d.tmi_degeri), d.tmi_degeri`,
    [LOGO_TUR_KARSILIGI_TURLERI],
  );
}

export async function logoKarsiligiYaz(db: Db, cesit: LogoKarsilikCesidi, tmiDegeri: string, logoDegeri: string | null, kisiId: number): Promise<void> {
  await db.sorgu(
    `INSERT INTO malzeme_logo_karsiligi (cesit, tmi_degeri, logo_degeri, guncelleyen_kisi_id) VALUES ($1, $2, $3, $4)
     ON CONFLICT (cesit, tmi_degeri) DO UPDATE SET logo_degeri = EXCLUDED.logo_degeri, guncelleyen_kisi_id = EXCLUDED.guncelleyen_kisi_id, guncelleme = now()`,
    [cesit, tmiDegeri, logoDegeri, kisiId],
  );
}

export async function logoBirimSetiKullanimda(db: Db, kod: string): Promise<boolean> {
  const satir = await db.tek<{ var: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM malzeme_logo_karsiligi WHERE cesit = 'birim' AND logo_degeri = $1) AS var`,
    [kod],
  );
  return satir?.var === true;
}

/* ---------------- Ölçü birimi ve kategori listesi (kart #163) ---------------- */

export function olcuBirimleri(db: Db): Promise<{ kod: string; aktif: boolean }[]> {
  return db.sorgu('SELECT kod, aktif FROM malzeme_birimi ORDER BY aktif DESC, kod');
}

// 3400-2: teklif kaleminin birim listesi; aktif birimler ve Logo birim karşılığı (yoksa null).
export function satisBirimleri(db: Db): Promise<{ kod: string; logoBirimSeti: string | null }[]> {
  return db.sorgu(
    `SELECT b.kod, k.logo_degeri AS "logoBirimSeti" FROM malzeme_birimi b
       LEFT JOIN malzeme_logo_karsiligi k ON k.cesit = 'birim' AND k.tmi_degeri = b.kod
      WHERE b.aktif ORDER BY b.kod`,
  );
}

// 3400-3: mamul ve yarı mamul kartının yerlilik oranı (`kayit.g.yerlilik`, sayı); yoksa satır dönmez.
export function yerlilikOranlari(db: Db, nolar: readonly number[]): Promise<{ no: number; oran: string }[]> {
  return db.sorgu(
    `SELECT no, (kayit -> 'g' ->> 'yerlilik')::numeric(5,2)::text AS oran FROM malzeme_katalog_karti
      WHERE no = ANY($1::int[]) AND tur IN ('mamul', 'yarimamul')
        AND jsonb_typeof(kayit -> 'g') = 'object' AND jsonb_typeof(kayit -> 'g' -> 'yerlilik') = 'number'
        AND (kayit -> 'g' ->> 'yerlilik')::numeric BETWEEN 0 AND 100`,
    [nolar],
  );
}

export function birimTablosu(db: Db): Promise<{ kod: string; yerlesikListeler: string[] }[]> {
  return db.sorgu('SELECT kod, yerlesik_listeler AS "yerlesikListeler" FROM malzeme_birimi FOR UPDATE');
}

export async function birimleriYaz(db: Db, birimler: readonly { kod: string; aktif: boolean }[]): Promise<void> {
  await db.sorgu(
    `INSERT INTO malzeme_birimi (kod, aktif) SELECT * FROM unnest($1::text[], $2::boolean[])
     ON CONFLICT (kod) DO UPDATE SET aktif = EXCLUDED.aktif, guncelleme = now() WHERE malzeme_birimi.aktif IS DISTINCT FROM EXCLUDED.aktif`,
    [birimler.map((b) => b.kod), birimler.map((b) => b.aktif)],
  );
}

// 323 b: Satın alma için; dönüşümü olmayan kart satır vermez. Katsayının sondaki sıfırları atılır (50.000000 -> 50).
export interface BirimDonusumuSatiri { no: number; stokBirimi: string | null; alisBirimi: string; katsayi: string }
export function katalogBirimDonusumleri(db: Db, nolar: number[]): Promise<BirimDonusumuSatiri[]> {
  return db.sorgu<BirimDonusumuSatiri>(
    `SELECT k.no, ${KATALOG_BIRIM.replaceAll('kayit', 'k.kayit')} AS "stokBirimi", k.alis_birimi AS "alisBirimi", trim_scale(k.alis_katsayisi)::text AS katsayi
       FROM malzeme_katalog_karti k
      WHERE k.no = ANY($1::int[]) AND k.alis_birimi IS NOT NULL`,
    [nolar],
  );
}

export async function birimSecilebilirMi(db: Db, kod: string): Promise<boolean> {
  return (await db.tek<{ aktif: boolean }>('SELECT aktif FROM malzeme_birimi WHERE kod = $1', [kod]))?.aktif === true;
}

export async function kategoriAcikMi(db: Db, tur: string, kod: string): Promise<boolean> {
  return (await db.tek<{ var: boolean }>('SELECT true AS var FROM malzeme_kategorisi WHERE tur = $1 AND kod = $2 AND aktif', [tur, kod])) !== null;
}

export function kategoriTablosu(db: Db): Promise<{ tur: 'sarf' | 'demirbas' | 'hizmet'; kod: string; ad: string; kisaKod: string | null; yerlesik: boolean }[]> {
  return db.sorgu('SELECT tur, kod, ad, kisa_kod AS "kisaKod", yerlesik FROM malzeme_kategorisi FOR UPDATE');
}

// 2465: kategori ağacının sarf, demirbaş ve hizmet düğümleri; pasifler de döner.
export function kategoriSatirlari(db: Db): Promise<{ tur: 'sarf' | 'demirbas' | 'hizmet'; kod: string; ad: string; yerlesik: boolean; aktif: boolean }[]> {
  return db.sorgu('SELECT tur, kod, ad, yerlesik, aktif FROM malzeme_kategorisi');
}

export async function kategorileriYaz(
  db: Db, k: readonly { tur: string; kod: string; ad: string; kisaKod: string | null; aktif: boolean }[],
): Promise<void> {
  await db.sorgu(
    `INSERT INTO malzeme_kategorisi (tur, kod, ad, kisa_kod, yerlesik, aktif)
     SELECT tur, kod, ad, kisa, false, aktif FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::boolean[]) AS x (tur, kod, ad, kisa, aktif)
     ON CONFLICT (tur, kod) DO UPDATE SET ad = EXCLUDED.ad, kisa_kod = EXCLUDED.kisa_kod, aktif = EXCLUDED.aktif, guncelleme = now()
      WHERE (malzeme_kategorisi.ad, malzeme_kategorisi.kisa_kod, malzeme_kategorisi.aktif) IS DISTINCT FROM (EXCLUDED.ad, EXCLUDED.kisa_kod, EXCLUDED.aktif)`,
    [k.map((x) => x.tur), k.map((x) => x.kod), k.map((x) => x.ad), k.map((x) => x.kisaKod), k.map((x) => x.aktif)],
  );
}

// Değişiklik talebi kartın kaydında durur; katalogdaki sayım gibi iptal dışındaki her kartta sayılır.
// Deneme işaretli kart (gizli) sayılmaz (3395 madde 2).
export async function onayBekleyenKartSayisi(db: Db, gizli: readonly number[]): Promise<number> {
  const r = await db.tek<{ n: number }>(
    `SELECT count(*)::int AS n FROM malzeme_katalog_karti
      WHERE (onay_durumu = 'onayda' OR (onay_durumu <> 'iptal' AND kayit->'talep'->>'durum' = 'beklemede'))
        AND NOT (no = ANY($1::int[]))`,
    [[...gizli]],
  );
  return r?.n ?? 0;
}

/* ---------------- Koddan kart ve örnek veri (kart #906) ---------------- */

// Güncel kod önce; yoksa yeni koda geçmiş kartın önceki kodu (2116h: basılı etiket ve eski kayıtlar onu taşır). Önceki kod aynı
// önekte bir daha verilmez; Logo'dan alınan kart aynı kodu alırsa güncel kod kazanır.
export async function katalogKartNoKoddan(db: Db, stokKodu: string): Promise<number | null> {
  return (await db.tek<{ no: number }>(
    `SELECT no FROM malzeme_katalog_karti WHERE stok_kodu = $1 OR onceki_kodlar @> ARRAY[$1::text] ORDER BY (stok_kodu = $1) DESC, no LIMIT 1`, [stokKodu],
  ))?.no ?? null;
}

export async function katalogKartNoKimlikten(db: Db, kimlik: string): Promise<number | null> {
  return (await db.tek<{ no: number }>('SELECT no FROM malzeme_katalog_karti WHERE kimlik = $1', [kimlik]))?.no ?? null;
}

export async function ornekKartVarMi(db: Db): Promise<boolean> {
  return (await db.tek<{ var: boolean }>(`SELECT EXISTS (SELECT 1 FROM malzeme_katalog_karti WHERE kimlik LIKE 'ornek-%') AS var`))?.var === true;
}

/* ---------------- Demirbaş teknik bilgisi (1595) ---------------- */
// Ölçüler numeric saklanır; sayı olarak döner (para değildir, kuruş yuvarlaması gerekmez).
const DEMIRBAS_TEKNIK_SUTUNLARI = [
  ['tezgahTuru', 'tezgah_turu', ''], ['eksenSayisi', 'eksen_sayisi', ''], ['xKursuMm', 'x_kursu_mm', '::float8'], ['yKursuMm', 'y_kursu_mm', '::float8'],
  ['zKursuMm', 'z_kursu_mm', '::float8'], ['tablaEnMm', 'tabla_en_mm', '::float8'], ['tablaBoyMm', 'tabla_boy_mm', '::float8'],
  ['tablaYukuKg', 'tabla_yuku_kg', '::float8'], ['azamiDevir', 'azami_devir', ''], ['isMiliGucuKw', 'is_mili_gucu_kw', '::float8'],
  ['isMiliKonigi', 'is_mili_konigi', ''], ['takimCebi', 'takim_cebi', ''], ['tornalamaCapiMm', 'tornalama_capi_mm', '::float8'],
  ['tornalamaBoyuMm', 'tornalama_boyu_mm', '::float8'], ['cubukGecisCapiMm', 'cubuk_gecis_capi_mm', '::float8'],
  ['konumlamaHassasiyetiMm', 'konumlama_hassasiyeti_mm', '::float8'], ['calismaTuketimiKwh', 'calisma_tuketimi_kwh', '::float8'],
  ['beklemeTuketimiKwh', 'bekleme_tuketimi_kwh', '::float8'],
] as const satisfies readonly (readonly [keyof DemirbasTeknikAlanlari, string, string])[];

export interface DemirbasTeknikSatiri {
  surum: number; makineId: number | null; guncelleme: string; alanlar: DemirbasTeknikAlanlari;
}

export async function demirbasTeknikGetir(db: Db, kimlik: string, kilit = false): Promise<DemirbasTeknikSatiri | null> {
  const secim = DEMIRBAS_TEKNIK_SUTUNLARI.map(([ad, sutun, tip]) => `${sutun}${tip} AS "${ad}"`).join(', ');
  const satir = await db.tek<Record<string, unknown> & { surum: number; makineId: number | null; guncelleme: string }>(
    `SELECT surum, makine_id AS "makineId", ${zamanMetni('guncelleme')} AS guncelleme, ${secim}
       FROM malzemeler_demirbas_teknik WHERE kart_kimlik = $1${kilit ? ' FOR UPDATE' : ''}`, [kimlik]);
  if (!satir) return null;
  const alanlar = Object.fromEntries(DEMIRBAS_TEKNIK_SUTUNLARI.map(([ad]) => [ad, satir[ad] ?? null])) as DemirbasTeknikAlanlari;
  return { surum: satir.surum, makineId: satir.makineId, guncelleme: satir.guncelleme, alanlar };
}

// 3321-2: makineye bağlı demirbaş kartının iş mili gücü (kW); bağ ya da değer yoksa satır dönmez.
export function makineIsMiliGucleri(db: Db, makineIdler: readonly number[]): Promise<{ makineId: number; gucKw: number }[]> {
  return db.sorgu<{ makineId: number; gucKw: number }>(
    `SELECT makine_id AS "makineId", is_mili_gucu_kw::float8 AS "gucKw" FROM malzemeler_demirbas_teknik
      WHERE makine_id = ANY($1::int[]) AND is_mili_gucu_kw > 0`, [makineIdler]);
}

export function demirbasOzellikleri(db: Db, kimlik: string): Promise<DemirbasOzelligi[]> {
  return db.sorgu<DemirbasOzelligi>(
    'SELECT ad, deger, birim FROM malzemeler_demirbas_ozellik WHERE kart_kimlik = $1 ORDER BY sira', [kimlik]);
}

export async function demirbasTeknikEkle(db: Db, kimlik: string, makineId: number | null, a: DemirbasTeknikAlanlari, kisiId: number): Promise<void> {
  const sutunlar = DEMIRBAS_TEKNIK_SUTUNLARI.map(([, sutun]) => sutun);
  const degerler = DEMIRBAS_TEKNIK_SUTUNLARI.map(([ad]) => a[ad]);
  await db.sorgu(
    `INSERT INTO malzemeler_demirbas_teknik (kart_kimlik, makine_id, guncelleyen_kisi_id, ${sutunlar.join(', ')})
     VALUES ($1, $2, $3, ${sutunlar.map((_, i) => `$${i + 4}`).join(', ')})`,
    [kimlik, makineId, kisiId, ...degerler]);
}

// Koşullu yazma: sürüm tutmazsa satır dönmez.
export function demirbasTeknikGuncelle(db: Db, kimlik: string, surum: number, makineId: number | null, a: DemirbasTeknikAlanlari, kisiId: number): Promise<{ surum: number } | null> {
  const atama = DEMIRBAS_TEKNIK_SUTUNLARI.map(([, sutun], i) => `${sutun} = $${i + 5}`).join(', ');
  return db.tek<{ surum: number }>(
    `UPDATE malzemeler_demirbas_teknik SET makine_id = $3, guncelleyen_kisi_id = $4, guncelleme = now(), surum = surum + 1, ${atama}
      WHERE kart_kimlik = $1 AND surum = $2 RETURNING surum`,
    [kimlik, surum, makineId, kisiId, ...DEMIRBAS_TEKNIK_SUTUNLARI.map(([ad]) => a[ad])]);
}

export async function demirbasOzellikleriYaz(db: Db, kimlik: string, ozellikler: readonly DemirbasOzelligi[]): Promise<void> {
  await db.sorgu('DELETE FROM malzemeler_demirbas_ozellik WHERE kart_kimlik = $1', [kimlik]);
  if (ozellikler.length === 0) return;
  await db.sorgu(
    `INSERT INTO malzemeler_demirbas_ozellik (kart_kimlik, sira, ad, deger, birim)
     SELECT $1, o.sira, o.ad, o.deger, o.birim FROM unnest($2::text[], $3::text[], $4::text[]) WITH ORDINALITY AS o(ad, deger, birim, sira)`,
    [kimlik, ozellikler.map((o) => o.ad), ozellikler.map((o) => o.deger), ozellikler.map((o) => o.birim)]);
}

// Makine kimliğinden bağlı kart (makine seçeneklerinde başka karta bağlı olanı göstermek için).
export async function makineBagliKartlari(db: Db): Promise<Map<number, string>> {
  const satirlar = await db.sorgu<{ makineId: number; kimlik: string }>(
    'SELECT makine_id AS "makineId", kart_kimlik AS kimlik FROM malzemeler_demirbas_teknik WHERE makine_id IS NOT NULL');
  return new Map(satirlar.map((s) => [s.makineId, s.kimlik]));
}

export function katalogKartTuru(db: Db, kimlik: string): Promise<{ tur: string; onayDurumu: string } | null> {
  return db.tek<{ tur: string; onayDurumu: string }>(
    'SELECT tur, onay_durumu AS "onayDurumu" FROM malzeme_katalog_karti WHERE kimlik = $1', [kimlik]);
}

/* ---------------- Logo'dan gelen kartlar (2116) ---------------- */

export interface LogoIcinTmiKarti {
  kimlik: string; stokKodu: string; ad: string | null; aciklama1: string | null; aciklama2: string | null; aciklama3: string | null;
  onayDurumu: KatalogKartDurumu; surum: number; logoKayitNo: string | null; logoGonderimDurumu: string | null; birim: string | null;
  logoGuncellemeDurumu: string | null; logoGuncellemeHata: string | null;
}
// 3313: belge satırlarındaki kartların Logo kaydı ve türü (talep fişine hizmet satırı yazılmaz). Kodu bulunmayan satır dönmez.
export function logoKartDurumlari(db: Db, kodlar: readonly string[]): Promise<{ stokKodu: string; logoKayitli: boolean; hizmet: boolean }[]> {
  return db.sorgu(
    `SELECT stok_kodu AS "stokKodu", logo_kayit_no IS NOT NULL AS "logoKayitli", tur = 'hizmet' AS hizmet
       FROM malzeme_katalog_karti WHERE stok_kodu = ANY($1::text[])`,
    [kodlar],
  );
}

export function koddanKartKimlikleri(db: Db, kodlar: readonly string[]): Promise<{ kod: string; kimlik: string }[]> {
  return db.sorgu('SELECT stok_kodu AS kod, kimlik FROM malzeme_katalog_karti WHERE stok_kodu = ANY($1::text[])', [kodlar]);
}

// 3344: kartın Logo kayıt numarası (gönderilmiş ya da Logo'da bulunup bağlanmış); rozet için.
export function logoKayitNolari(db: Db, nolar: readonly number[]): Promise<{ no: number; logoKayitNo: string }[]> {
  return db.sorgu(
    `SELECT no, logo_kayit_no::text AS "logoKayitNo" FROM malzeme_katalog_karti WHERE no = ANY($1::int[]) AND logo_kayit_no IS NOT NULL`,
    [nolar],
  );
}

// Logo kayıt numarasıyla bağlı ya da aynı stok kodlu kartlar (iptal dahil: kodu yeniden verilmez).
export function logoIcinTmiKartlari(db: Db, refler: readonly string[], kodlar: readonly string[]): Promise<LogoIcinTmiKarti[]> {
  return db.sorgu(
    `SELECT kimlik, stok_kodu AS "stokKodu", ${KATALOG_AD} AS ad, aciklama_1 AS aciklama1, aciklama_2 AS aciklama2, aciklama_3 AS aciklama3,
            onay_durumu AS "onayDurumu", surum, logo_kayit_no AS "logoKayitNo", logo_gonderim_durumu AS "logoGonderimDurumu", ${KATALOG_BIRIM} AS birim,
            logo_guncelleme_durumu AS "logoGuncellemeDurumu", logo_guncelleme_hata AS "logoGuncellemeHata"
       FROM malzeme_katalog_karti WHERE logo_kayit_no = ANY($1::text[]) OR stok_kodu = ANY($2::text[])`,
    [refler, kodlar],
  );
}

// 3632: katalog kartından Logo'ya gönder, kartı kimliğiyle okur.
export function logoKartiKimlikle(db: Db, kimlik: string): Promise<LogoIcinTmiKarti | null> {
  return db.tek(
    `SELECT kimlik, stok_kodu AS "stokKodu", ${KATALOG_AD} AS ad, aciklama_1 AS aciklama1, aciklama_2 AS aciklama2, aciklama_3 AS aciklama3,
            onay_durumu AS "onayDurumu", surum, logo_kayit_no AS "logoKayitNo", logo_gonderim_durumu AS "logoGonderimDurumu", ${KATALOG_BIRIM} AS birim,
            logo_guncelleme_durumu AS "logoGuncellemeDurumu", logo_guncelleme_hata AS "logoGuncellemeHata"
       FROM malzeme_katalog_karti WHERE kimlik = $1`,
    [kimlik],
  );
}

// 2116h: yeni koda geçiş yalnız sırayı değiştirir ve eski kodu önceki kodlara ekler (tetik başka değişikliği reddeder).
// Gönderimi hata almış kart yeniden kuyruğa girer: hata çoğunlukla Logo'daki aynı koddur.
export function yeniKodaGec(
  db: Db, kimlik: string, sira: number, o: { surum: number; kisiId: number },
): Promise<{ surum: number; stokKodu: string; eskiKod: string } | null> {
  return db.tek(
    `UPDATE malzeme_katalog_karti k
        SET sira_no = $2, onceki_kodlar = k.onceki_kodlar || k.stok_kodu,
            logo_gonderim_durumu = CASE WHEN k.logo_gonderim_durumu = 'hata' THEN 'bekliyor' ELSE k.logo_gonderim_durumu END,
            logo_hata = CASE WHEN k.logo_gonderim_durumu = 'hata' THEN NULL ELSE k.logo_hata END,
            logo_gonderim_zamani = CASE WHEN k.logo_gonderim_durumu = 'hata' THEN NULL ELSE k.logo_gonderim_zamani END,
            surum = k.surum + 1, guncelleyen_kisi_id = $4, guncelleme = now()
      WHERE k.kimlik = $1 AND k.surum = $3 AND k.logo_kayit_no IS NULL
      RETURNING k.surum, k.stok_kodu AS "stokKodu", k.onceki_kodlar[cardinality(k.onceki_kodlar)] AS "eskiKod"`,
    [kimlik, sira, o.surum, o.kisiId],
  );
}

export async function kartinLogoKayitNosu(db: Db, kimlik: string): Promise<string | null> {
  return (await db.tek<{ no: string | null }>('SELECT logo_kayit_no::text AS no FROM malzeme_katalog_karti WHERE kimlik = $1', [kimlik]))?.no ?? null;
}

export async function kartinOneki(db: Db, kimlik: string): Promise<string | null> {
  return (await db.tek<{ onek: string }>('SELECT onek FROM malzeme_katalog_karti WHERE kimlik = $1', [kimlik]))?.onek ?? null;
}

// 3316 (Risk K1): Logo'daki CORE biçimli kart alınınca önekin sayacı en az o kartın sırasına alınır: sayaç Logo'daki kodların
// gerisindeyse yeni kod Logo'daki dolu kodlara çarpmasın.
export async function katalogSirasiniIlerlet(db: Db, onek: string, sira: number): Promise<void> {
  await db.sorgu(
    `INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, $2)
     ON CONFLICT (onek) DO UPDATE SET son_sira = GREATEST(malzeme_katalog_kod_sirasi.son_sira, EXCLUDED.son_sira)`,
    [onek, sira],
  );
}

// Kart Logo'da var: gönderilmiş sayılır, gönderim kuyruğu onu almaz (döngü önlemi). Bağlamada kartın sürümü tutmalı ve Logo kaydı boş olmalı.
export async function logoKaydiYaz(
  db: Db, kimlik: string, l: { kayitNo: string; kartTuru: string | null; birimSeti: string | null }, o: { surum: number | null; kisiId: number },
): Promise<{ surum: number } | null> {
  return db.tek(
    `UPDATE malzeme_katalog_karti
        SET logo_kayit_no = $2, logo_gonderim_durumu = 'gonderildi', logo_gonderim_zamani = now(), logo_hata = NULL,
            logo_kart_turu = $3, logo_birim_seti = $4, surum = surum + 1, guncelleyen_kisi_id = $6, guncelleme = now()
      WHERE kimlik = $1 AND logo_kayit_no IS NULL AND ($5::int IS NULL OR surum = $5)
      RETURNING surum`,
    [kimlik, l.kayitNo, l.kartTuru, l.birimSeti, o.surum, o.kisiId],
  );
}

/* ---------------- 3474-3: kartın "Eski / ERP kodu" Logo'daki kod olur ---------------- */


// Aynı ERP kodu iki canlı kartta olmaz (benzer kart denetimi); karşılaştırma büyük-küçük harf ve boşluktan bağımsız.
export async function erpKoduKullananKart(db: Db, kod: string, haricKimlik: string | null): Promise<string | null> {
  const r = await db.tek<{ stokKodu: string }>(
    `SELECT k.stok_kodu AS "stokKodu" FROM malzeme_katalog_karti k
      WHERE k.onay_durumu <> 'iptal' AND upper(${ERP_KODU('k')}) = upper(btrim($1)) AND ($2::text IS NULL OR k.kimlik <> $2)
      ORDER BY k.no LIMIT 1`,
    [kod, haricKimlik],
  );
  return r?.stokKodu ?? null;
}

// Alan yalnız boşsa yazılır; dolu ve farklı alan ezilmez. Yazılırsa kartın sürümü artar.
export async function erpKoduDoldur(
  db: Db, kimlik: string, kod: string, kisiId: number,
): Promise<{ sonuc: ErpKoduSonucu; mevcut: string | null; surum: number } | null> {
  const kart = await db.tek<{ mevcut: string | null; surum: number }>(
    `SELECT ${ERP_KODU('k')} AS mevcut, k.surum FROM malzeme_katalog_karti k WHERE k.kimlik = $1 FOR UPDATE`,
    [kimlik],
  );
  if (!kart) return null;
  if (kart.mevcut !== null) {
    return { sonuc: kart.mevcut.toUpperCase() === kod.trim().toUpperCase() ? 'ayni' : 'farkli', mevcut: kart.mevcut, surum: kart.surum };
  }
  if ((await erpKoduKullananKart(db, kod, kimlik)) !== null) return { sonuc: 'mukerrer', mevcut: null, surum: kart.surum };
  const r = await db.tek<{ surum: number }>(
    `UPDATE malzeme_katalog_karti
        SET kayit = jsonb_set(kayit, '{com,eskiKod}', to_jsonb(btrim($2)), true), surum = surum + 1, guncelleyen_kisi_id = $3, guncelleme = now()
      WHERE kimlik = $1 AND jsonb_typeof(kayit -> 'com') = 'object'
      RETURNING surum`,
    [kimlik, kod, kisiId],
  );
  return r ? { sonuc: 'yazildi', mevcut: null, surum: r.surum } : null;
}

// Geri almada yalnız bu işlemin yazdığı değer silinir; kullanıcı sonradan değiştirdiyse dokunulmaz. Sürümü bağı çözen yazma artırır.
export async function erpKoduSil(db: Db, kimlik: string, kod: string): Promise<void> {
  await db.sorgu(
    `UPDATE malzeme_katalog_karti k SET kayit = k.kayit #- '{com,eskiKod}'
      WHERE k.kimlik = $1 AND ${ERP_KODU('k')} = btrim($2)`,
    [kimlik, kod],
  );
}

export interface ErpKoduAdayi { kimlik: string; stokKodu: string; logoKayitNo: string; erpKodu: string | null }

export async function erpKoduBosBagliSayisi(db: Db): Promise<number> {
  const r = await db.tek<{ n: number }>(
    `SELECT count(*)::int AS n FROM malzeme_katalog_karti k
      WHERE k.logo_kayit_no IS NOT NULL AND k.onay_durumu <> 'iptal' AND ${ERP_KODU('k')} IS NULL`,
  );
  return r?.n ?? 0;
}

// Logo'ya bağlı canlı kartlar ve ERP kodları; doldurma ve fark listesi bunlardan kurulur.
export function logoyaBagliKartlarinErpKodlari(db: Db): Promise<ErpKoduAdayi[]> {
  return db.sorgu<ErpKoduAdayi>(
    `SELECT k.kimlik, k.stok_kodu AS "stokKodu", k.logo_kayit_no AS "logoKayitNo", ${ERP_KODU('k')} AS "erpKodu"
       FROM malzeme_katalog_karti k
      WHERE k.logo_kayit_no IS NOT NULL AND k.onay_durumu <> 'iptal'
      ORDER BY k.stok_kodu, k.no`,
  );
}

// 2116-2 a: kullanıcı Logo'dakini alınca açıklamalar Logo'dan yazılır; ad güncellemesi kuyruğa girmez (Logo'da zaten bu değer var).
export async function logoAciklamalariniYaz(
  db: Db, kimlik: string, a: [string | null, string | null, string | null], o: { surum: number; kisiId: number },
): Promise<{ surum: number } | null> {
  return db.tek(
    `UPDATE malzeme_katalog_karti SET aciklama_1 = $2, aciklama_2 = $3, aciklama_3 = $4, surum = surum + 1, guncelleyen_kisi_id = $6, guncelleme = now()
      WHERE kimlik = $1 AND surum = $5 AND logo_kayit_no IS NOT NULL
      RETURNING surum`,
    [kimlik, a[0], a[1], a[2], o.surum, o.kisiId],
  );
}

/* ---------------- 3068 a: Logo geçişi toplu işlem izi ve geri alma ---------------- */

// erpKodu: bağlamanın kartın ERP kodu alanına yazdığı değer (3474-3); geri almada yalnız bu silinir. Eski izlerde yoktur.
export interface LogoGonderimAlanlari { durum: string | null; zaman: string | null; hata: string | null; kartTuru: string | null; birimSeti: string | null; erpKodu?: string | null }

export function logoGonderimAlanlari(db: Db, kimlik: string): Promise<LogoGonderimAlanlari | null> {
  return db.tek<LogoGonderimAlanlari>(
    `SELECT logo_gonderim_durumu AS durum, logo_gonderim_zamani::text AS zaman, logo_hata AS hata, logo_kart_turu AS "kartTuru", logo_birim_seti AS "birimSeti"
       FROM malzeme_katalog_karti WHERE kimlik = $1`,
    [kimlik],
  );
}

export async function gecisIziYaz(
  db: Db, i: { islem: string; kimlik: string; tur: 'al' | 'bagla'; logoKayitNo: string; onceki: LogoGonderimAlanlari | null; kisiId: number },
): Promise<void> {
  await db.sorgu(
    `INSERT INTO malzeme_logo_gecis_izi (islem, kart_no, tur, logo_kayit_no, surum, onceki, kisi_id)
     SELECT $1, no, $3, $4, surum, $5::jsonb, $6 FROM malzeme_katalog_karti WHERE kimlik = $2`,
    [i.islem, i.kimlik, i.tur, i.logoKayitNo, i.onceki === null ? null : JSON.stringify(i.onceki), i.kisiId],
  );
}

export interface GecisIzi {
  kartNo: number; kimlik: string; stokKodu: string; tur: 'al' | 'bagla'; izSurumu: number; surum: number;
  izKayitNo: string; logoKayitNo: string | null; logoPasifDurumu: string | null; onceki: LogoGonderimAlanlari | null;
}

// Kartlar kilitlenir: geri alma ile aynı anda kartı değiştiren beklesin, sürüm karşılaştırması tutarlı olsun.
export function gecisIzleri(db: Db, islem: string, kisiId: number): Promise<GecisIzi[]> {
  return db.sorgu<GecisIzi>(
    `SELECT k.no AS "kartNo", k.kimlik, k.stok_kodu AS "stokKodu", i.tur, i.surum AS "izSurumu", k.surum, i.logo_kayit_no AS "izKayitNo",
            k.logo_kayit_no AS "logoKayitNo", k.logo_pasif_durumu AS "logoPasifDurumu", i.onceki
       FROM malzeme_logo_gecis_izi i JOIN malzeme_katalog_karti k ON k.no = i.kart_no
      WHERE i.islem = $1 AND i.kisi_id = $2
      ORDER BY k.no
        FOR UPDATE OF k`,
    [islem, kisiId],
  );
}

// Koruma tetiği yalnız bu kart için gevşer (transaction'a özgü); boş değer kapatır.
export async function geriAlinanKart(db: Db, kimlik: string | null): Promise<void> {
  await db.sorgu("SELECT set_config('tmiv2.logo_gecis_geri_al', $1, true)", [kimlik ?? '']);
}

export async function logoBaginiGeriAl(db: Db, kimlik: string, onceki: LogoGonderimAlanlari, kisiId: number): Promise<void> {
  await db.sorgu(
    `UPDATE malzeme_katalog_karti
        SET logo_kayit_no = NULL, logo_kart_turu = $5, logo_birim_seti = $6,
            logo_gonderim_durumu = $2, logo_gonderim_zamani = $3::timestamptz, logo_hata = $4,
            surum = surum + 1, guncelleyen_kisi_id = $7, guncelleme = now()
      WHERE kimlik = $1`,
    [kimlik, onceki.durum, onceki.zaman, onceki.hata, onceki.kartTuru, onceki.birimSeti, kisiId],
  );
}

export async function gecisIziSil(db: Db, islem: string, kartNo: number): Promise<void> {
  await db.sorgu('DELETE FROM malzeme_logo_gecis_izi WHERE islem = $1 AND kart_no = $2', [islem, kartNo]);
}

/* ---------------- 4530: kartın SmartES stok kodu ---------------- */

export interface SmartesKoduKarti { no: number; kimlik: string; stokKodu: string; ad: string | null; onayDurumu: string; smartesKodu: string | null; surum: number }
const SMARTES_KARTI = `k.no, k.kimlik, k.stok_kodu AS "stokKodu", ${KATALOG_AD.replaceAll('kayit', 'k.kayit')} AS ad, k.onay_durumu AS "onayDurumu",
       k.smartes_kodu AS "smartesKodu", k.surum FROM malzeme_katalog_karti k`;
// Etkin kart: tekil dizinle aynı koşul (malzeme_katalog_karti_smartes_kodu_tek).
const SMARTES_ETKIN = `k.onay_durumu IN ('taslak', 'onayda', 'aktif')`;

export function smartesKoduKarti(db: Db, kart: { no: number } | { kimlik: string }, kilitle = false): Promise<SmartesKoduKarti | null> {
  const [kosul, deger] = 'no' in kart ? ['k.no = $1', kart.no] : ['k.kimlik = $1', kart.kimlik];
  return db.tek<SmartesKoduKarti>(`SELECT ${SMARTES_KARTI} WHERE ${kosul}${kilitle ? ' FOR UPDATE' : ''}`, [deger]);
}

// Büyük-küçük harf ve baş/son boşluktan bağımsız; yalnız etkin kartlar.
export function smartesKodundanKart(db: Db, kod: string, haricNo: number | null = null): Promise<SmartesKoduKarti | null> {
  return db.tek<SmartesKoduKarti>(
    `SELECT ${SMARTES_KARTI} WHERE ${SMARTES_ETKIN} AND upper(k.smartes_kodu) = upper(btrim($1)) AND ($2::int IS NULL OR k.no <> $2) ORDER BY k.no LIMIT 1`,
    [kod, haricNo],
  );
}

export function smartesKodlari(db: Db, nolar: readonly number[]): Promise<{ no: number; smartesKodu: string }[]> {
  return db.sorgu<{ no: number; smartesKodu: string }>(
    `SELECT no, smartes_kodu AS "smartesKodu" FROM malzeme_katalog_karti WHERE no = ANY($1::int[]) AND smartes_kodu IS NOT NULL`, [nolar],
  );
}

// Otomatik yazı (4531): yalnız kodu boş karta; yazan kişi değişmez (defterde kişi boş kalır: sistem).
export function smartesKoduBosaYaz(db: Db, no: number, kod: string): Promise<{ surum: number } | null> {
  return db.tek<{ surum: number }>(
    `UPDATE malzeme_katalog_karti SET smartes_kodu = $2, surum = surum + 1, guncelleme = now() WHERE no = $1 AND smartes_kodu IS NULL RETURNING surum`,
    [no, kod],
  );
}

export function smartesKoduYaz(db: Db, no: number, kod: string | null, kisiId: number): Promise<{ surum: number } | null> {
  return db.tek<{ surum: number }>(
    `UPDATE malzeme_katalog_karti SET smartes_kodu = $2, surum = surum + 1, guncelleyen_kisi_id = $3, guncelleme = now() WHERE no = $1 RETURNING surum`,
    [no, kod, kisiId],
  );
}

// 4596 M7: açılış sayımı birleştirmesi kartları kart onayından önce ve aynı sırayla (no) kilitler: onay kart satırını kilitleyip açılış
// sayımını çağırır, birleştirme de önce kart satırını alır; ikisi kilitlenmeye düşmez.
export async function kartlariKilitle(db: Db, nolar: readonly number[]): Promise<void> {
  await db.sorgu('SELECT no FROM malzeme_katalog_karti WHERE no = ANY($1::int[]) ORDER BY no FOR UPDATE', [[...nolar]]);
}
