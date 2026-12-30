import { z } from 'zod';
import { kayitIziSemasi } from '../kayit-izi.ts';
import { GENEL_PROJE_EKI, PROJE_KATEGORI_KODLARI } from './proje-kategorileri.ts';
import { listeCevapSemasi, listeSorguAlanlari, siralamaSorguAlanlari } from '../liste.ts';
import { beklenenSurum, surumSemasi } from '../surum.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';
import { KATEGORI_AGACI_TURLERI } from './kategori-agaci-sabitleri.ts';
import { LOGO_CARI_ARAMA_EN_AZ, LOGO_CARI_OKUMA_PARTISI, LOGO_CARI_SAYFA_BOYU, LOGO_CARI_SONUC_SINIRI, LOGO_CARI_TOPLU_SINIRI } from './logo-gecisi-sabitleri.ts';

export { LOGO_CARI_ARAMA_EN_AZ, LOGO_CARI_OKUMA_PARTISI, LOGO_CARI_SAYFA_BOYU, LOGO_CARI_SONUC_SINIRI, LOGO_CARI_TOPLU_SINIRI };

export const FIRMA_TURLERI = ['musteri', 'tedarikci', 'ikisi'] as const;
export const LOGO_GONDERIM_DURUMLARI = ['bekliyor', 'gonderildi', 'hata'] as const;
export const FIRMA_ARAMA_SINIRI = 50;
// Firmanın kartındaki adres merkez adresidir; bu türler kartın yanında tutulan öteki adreslerdir (karar S5, kart #1164).
export const ADRES_TURLERI = ['fatura', 'teslim', 'sube'] as const;
export const ADRES_SINIRI = 50;
// Plan bedelinin müşteri sınıfı (265 a); çarpanları plan tutar, boş sınıf 1,0 sayılır.
export const MUSTERI_SINIFLARI = ['A', 'B', 'C'] as const;

// Firmanın varsayılan para birimi (kart 1829): yürürlükteki ISO 4217 ödeme para birimleri. Fon, maden ve deneme kodları
// (XAU, XDR, XXX gibi) ile yürürlükten kalkanlar (BGN, ANG, SLL, ZWL) yoktur. Veritabanı kısıtı yalnız üç büyük harfe bakar;
// liste değişirse kayıtlı firma bozulmaz, yalnız yeni yazma denetlenir.
export const PARA_BIRIMI_KODLARI = [
  'AED', 'AFN', 'ALL', 'AMD', 'AOA', 'ARS', 'AUD', 'AWG', 'AZN', 'BAM', 'BBD', 'BDT', 'BHD', 'BIF', 'BMD', 'BND', 'BOB', 'BRL', 'BSD',
  'BTN', 'BWP', 'BYN', 'BZD', 'CAD', 'CDF', 'CHF', 'CLP', 'CNY', 'COP', 'CRC', 'CUP', 'CVE', 'CZK', 'DJF', 'DKK', 'DOP', 'DZD', 'EGP',
  'ERN', 'ETB', 'EUR', 'FJD', 'FKP', 'GBP', 'GEL', 'GHS', 'GIP', 'GMD', 'GNF', 'GTQ', 'GYD', 'HKD', 'HNL', 'HTG', 'HUF', 'IDR', 'ILS',
  'INR', 'IQD', 'IRR', 'ISK', 'JMD', 'JOD', 'JPY', 'KES', 'KGS', 'KHR', 'KMF', 'KPW', 'KRW', 'KWD', 'KYD', 'KZT', 'LAK', 'LBP', 'LKR',
  'LRD', 'LSL', 'LYD', 'MAD', 'MDL', 'MGA', 'MKD', 'MMK', 'MNT', 'MOP', 'MRU', 'MUR', 'MVR', 'MWK', 'MXN', 'MYR', 'MZN', 'NAD', 'NGN',
  'NIO', 'NOK', 'NPR', 'NZD', 'OMR', 'PAB', 'PEN', 'PGK', 'PHP', 'PKR', 'PLN', 'PYG', 'QAR', 'RON', 'RSD', 'RUB', 'RWF', 'SAR', 'SBD',
  'SCR', 'SDG', 'SEK', 'SGD', 'SHP', 'SLE', 'SOS', 'SRD', 'SSP', 'STN', 'SVC', 'SYP', 'SZL', 'THB', 'TJS', 'TMT', 'TND', 'TOP', 'TRY',
  'TTD', 'TWD', 'TZS', 'UAH', 'UGX', 'USD', 'UYU', 'UZS', 'VES', 'VND', 'VUV', 'WST', 'XAF', 'XCD', 'XCG', 'XOF', 'XPF', 'YER', 'ZAR',
  'ZMW', 'ZWG',
] as const;
const PARA_BIRIMI_KUMESI: ReadonlySet<string> = new Set(PARA_BIRIMI_KODLARI);
export const PARA_BIRIMI_ILETISI = 'Geçerli bir para birimi kodu girin (TRY, USD, EUR gibi).';
export const paraBirimiGecerliMi = (kod: string): boolean => PARA_BIRIMI_KUMESI.has(kod);

export const firmaTuru = z.enum(FIRMA_TURLERI);
export type FirmaTuru = z.output<typeof firmaTuru>;
export const adresTuru = z.enum(ADRES_TURLERI);
export type AdresTuru = z.output<typeof adresTuru>;
export const musteriSinifi = z.enum(MUSTERI_SINIFLARI);
export type MusteriSinifi = z.output<typeof musteriSinifi>;

// Boş metin "yok" demektir: saklanmaz, null olur.
const istegeBagli = (azami: number) => z
  .string()
  .trim()
  .max(azami, `En çok ${azami} karakter.`)
  .nullish()
  .transform((m) => (m === undefined || m === null || m === '' ? null : m));

const mantiksal = z.enum(['true', 'false']).optional().transform((d) => (d === undefined ? undefined : d === 'true'));
// Koordinat ondalık derecedir (WGS84); enlem ve boylam ya ikisi birlikte verilir ya hiçbiri (kural sunucuda ve kısıtta).
const enlem = z.number().min(-90, 'Enlem -90 ile 90 arasındadır.').max(90, 'Enlem -90 ile 90 arasındadır.').nullish().transform((v) => v ?? null);
const boylam = z.number().min(-180, 'Boylam -180 ile 180 arasındadır.').max(180, 'Boylam -180 ile 180 arasındadır.').nullish()
  .transform((v) => v ?? null);

export const kimlikParametresi = z.object({ id: z.coerce.number<number>().int().positive() });
export const adresParametresi = z.object({ id: z.coerce.number<number>().int().positive(), adresId: z.coerce.number<number>().int().positive() });

// Firma kartının kimlik alanları. Bakiye, risk ve tutar burada yoktur (finans rakamı, FNS-48); Logo kayıt numarası ve gönderim
// durumunu ekrandan kimse yazamaz, yalnız Logo köprüsü yazar (şemada yok, gelirse atılır).
// 4612 a: firmanın kısa adı proje kodunun önekidir (26-ASE-001). Boş gelirse veritabanı addan önerir; düzeltmede gönderilmezse kalır.
// Proje kategori kodları ve GEN kısaltma olamaz (önek hem müşteriyi hem kategoriyi göstermesin).
export const KISALTMA_BICIMI = /^[A-Z0-9]{2,5}$/;
export const KISALTMA_ILETISI = 'Kısaltma 2-5 büyük harf ya da rakamdır (ASE gibi).';
export const AYRILMIS_KISALTMA_ILETISI = 'Bu kısaltma proje kategorisi kodu; başka kısaltma seçin.';
const kisaltmaSemasi = z.string().trim().transform((k) => k.toLocaleUpperCase('tr').replaceAll('İ', 'I'))
  .pipe(z.string().regex(KISALTMA_BICIMI, KISALTMA_ILETISI)
    .refine((k) => !(PROJE_KATEGORI_KODLARI as readonly string[]).includes(k) && k !== GENEL_PROJE_EKI, AYRILMIS_KISALTMA_ILETISI));

export const firmaKimligi = z.object({
  kod: istegeBagli(40),
  kisaltma: kisaltmaSemasi.nullish().transform((k) => k ?? null),
  ad: z.string().trim().min(1, 'Firma adı boş olamaz.').max(200, 'En çok 200 karakter.'),
  tur: firmaTuru,
  fason: z.boolean().prefault(false),
  ulkeKodu: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, 'Ülke kodu iki harftir (TR gibi).').prefault('TR'),
  vergiNo: istegeBagli(30),
  vergiDairesi: istegeBagli(100),
  paraBirimi: z.string().trim().toUpperCase().refine(paraBirimiGecerliMi, PARA_BIRIMI_ILETISI).prefault('TRY'),
  vadeGunu: z.number().int().min(0, 'Vade günü 0 ile 365 arasındadır.').max(365, 'Vade günü 0 ile 365 arasındadır.').nullish()
    .transform((v) => v ?? null),
  adres: istegeBagli(500),
  ilce: istegeBagli(100),
  il: istegeBagli(100),
  postaKodu: istegeBagli(20),
  enlem,
  boylam,
  telefon: istegeBagli(40),
  ePosta: istegeBagli(200).refine((e) => e === null || /^[^@\s]+@[^@\s]+$/.test(e), 'E-posta biçimi geçersiz.'),
  logoCariKodu: istegeBagli(40),
  musteriSinifi: musteriSinifi.nullish().transform((v) => v ?? null),
});
export type FirmaKimligi = z.output<typeof firmaKimligi>;

// Aynı adlı firma yazılmadan önce sorulur: 409 ONAY_GEREKLI, ayrıntı `benzerFirmaAyrintisi`. Onay görülen kayıtlara bağlıdır:
// listede olmayan bir benzer çıkarsa sunucu yeniden sorar.
export const benzerFirma = z.object({
  id: z.number().int(), kod: z.string().nullable(), ad: z.string(), tur: firmaTuru, vergiNo: z.string().nullable(), il: z.string().nullable(), aktif: z.boolean(),
});
export type BenzerFirma = z.infer<typeof benzerFirma>;
export const benzerFirmaAyrintisi = z.object({ benzerFirmalar: z.array(benzerFirma).min(1) });
const benzerOnayi = z.array(z.number().int().positive()).max(500).optional();
// 4466: firmanın sattığı ya da yaptığı kategoriler (Malzemeler kategori ağacının (tür, kod) anahtarı) ve sektörleri. Sınırlar kuralda
// (MT-SNF), şema yalnız biçimi tutar: kural iletisi kullanıcıya alan adıyla gider.
export const SINIFLANDIRMA_KATEGORI_SINIRI = 40;
export const SINIFLANDIRMA_SEKTOR_SINIRI = 10;
export const SINIFLANDIRMA_NOT_SINIRI = 200;
export const KATEGORI_SUZGECI_DESENI = /^(hammadde|sarf|demirbas|hizmet)\|[^|\s]{1,40}$/;
export const SEKTOR_KODU_DESENI = /^[a-z][a-z0-9-]{1,29}$/;
export const kategoriTuru = z.enum(KATEGORI_AGACI_TURLERI);
const kategoriKodu = z.string().trim().min(1, 'Kategori kodu boş olamaz.').max(40, 'En çok 40 karakter.');
const sektorKodu = z.string().regex(SEKTOR_KODU_DESENI, 'Sektör kodu geçersiz.');
// 4513 D7 (TL.002): faaliyet türü sistemin sabit listesidir; çoklu. Tedarikçide en az bir (kural MT-SNF-6).
export const FAALIYET_TURLERI = ['uretim', 'tasarim', 'hizmet', 'hammadde'] as const;
export const faaliyetTuru = z.enum(FAALIYET_TURLERI);
export type FaaliyetTuru = z.output<typeof faaliyetTuru>;
// Kayıt sınırı kuralın işidir; burada yalnız aşırı büyük gövdeyi kesen geniş tavan vardır.
export const siniflandirmaIcerigi = z.object({
  kategoriler: z.array(z.object({
    tur: kategoriTuru,
    kod: kategoriKodu,
    aciklama: z.string().max(1000).nullish().transform((m) => (m === undefined || m === null ? null : m)),
  })).max(500),
  sektorler: z.array(sektorKodu).max(100),
  // Gelmezse kayıtlı faaliyet türleri değişmez (alandan önce yazılmış istemci).
  faaliyetTurleri: z.array(faaliyetTuru).max(20).optional(),
});
export type SiniflandirmaIcerigi = z.output<typeof siniflandirmaIcerigi>;
export const siniflandirmaKaydetGovdesi = siniflandirmaIcerigi.extend(beklenenSurum);
export type SiniflandirmaKaydetGovdesi = z.input<typeof siniflandirmaKaydetGovdesi>;
export type SiniflandirmaYazimi = z.output<typeof siniflandirmaKaydetGovdesi>;
// 5360: firma ve sınıflandırması tek işlemde yazılır; sınıflandırma reddedilirse firma da yazılmaz. Gelmezse kayıtlı sınıflandırmaya dokunulmaz.
const birlikteSiniflandirma = { siniflandirma: siniflandirmaIcerigi.optional() };
export const firmaEkleGovdesi = firmaKimligi.extend({ benzerOnayi, ...birlikteSiniflandirma });
export type FirmaEkleGovdesi = z.input<typeof firmaEkleGovdesi>;
// Düzeltmede koordinat gönderilmezse (ikisi de yoksa) kartınki korunur: koordinatı bilmeyen ekran (finans çerçevesi) onu silmesin.
// null açıkça siler.
const koordinatKorunur = { enlem: z.number().min(-90).max(90).nullable().optional(), boylam: z.number().min(-180).max(180).nullable().optional() };
// Sınıf da öyle: gönderilmezse korunur, null siler.
export const firmaGuncelleGovdesi = firmaKimligi.extend({ ...koordinatKorunur, musteriSinifi: musteriSinifi.nullable().optional(), ...birlikteSiniflandirma, ...beklenenSurum });
export type FirmaGuncelleGovdesi = z.input<typeof firmaGuncelleGovdesi>;
export type FirmaDuzeltmesi = z.output<typeof firmaGuncelleGovdesi>;
export const firmaDurumGovdesi = z.object(beklenenSurum);
export type FirmaDurumGovdesi = z.input<typeof firmaDurumGovdesi>;

export const firmaSemasi = z.object({
  id: z.number().int().positive(),
  kod: z.string().nullable(),
  // 4612 a: proje kodu öneki; sunucu her zaman yazar, isteğe bağlı olması alandan önceki istemci örnekleri içindir.
  kisaltma: z.string().optional(),
  ad: z.string(),
  tur: firmaTuru,
  fason: z.boolean(),
  ulkeKodu: z.string(),
  vergiNo: z.string().nullable(),
  vergiDairesi: z.string().nullable(),
  paraBirimi: z.string(),
  vadeGunu: z.number().int().nullable(),
  adres: z.string().nullable(),
  ilce: z.string().nullable(),
  il: z.string().nullable(),
  postaKodu: z.string().nullable(),
  enlem: z.number().nullable(),
  boylam: z.number().nullable(),
  telefon: z.string().nullable(),
  ePosta: z.string().nullable(),
  aktif: z.boolean(),
  logoCariKodu: z.string().nullable(),
  logoKayitNo: z.number().int().nullable(),
  logoGonderimDurumu: z.enum(LOGO_GONDERIM_DURUMLARI).nullable(),
  // 3391-2 a: firma kartında seçilmiş Logo CRM satış müşterisi kodu (tekliflerde kullanılır); yoksa Logo'daki bağ sırasının ilki.
  // Sunucu her zaman yazar; isteğe bağlı olması alandan önce yazılmış istemci örneklerini kırmamak içindir.
  logoCrmKodu: z.string().nullable().optional(),
  // Sunucu her zaman yazar; isteğe bağlı olması alandan önce yazılmış istemci örneklerini (Finans çerçevesi testi) kırmamak içindir.
  musteriSinifi: musteriSinifi.nullable().optional(),
  // 3473: Logo'ya bağlanırken bırakılan son kod; isteğe bağlı olması alandan önce yazılmış istemci örneklerini kırmamak içindir.
  eskiKod: z.string().nullable().optional(),
  olusturma: zamanSemasi,
  guncelleme: zamanSemasi.nullable(),
  surum: surumSemasi,
});
export type Firma = z.output<typeof firmaSemasi>;
export const firmaCevabi = z.object({ firma: firmaSemasi });
export type FirmaCevabi = z.output<typeof firmaCevabi>;

// Kartın yanındaki adresler (fatura, teslim, şube); her biri kendi koordinatıyla.
export const adresKimligi = z.object({
  tur: adresTuru,
  ad: z.string().trim().min(1, 'Adresin adı boş olamaz.').max(100, 'En çok 100 karakter.'),
  adres: istegeBagli(500),
  ilce: istegeBagli(100),
  il: istegeBagli(100),
  postaKodu: istegeBagli(20),
  enlem,
  boylam,
});
export type AdresKimligi = z.output<typeof adresKimligi>;
export const adresEkleGovdesi = adresKimligi.extend(beklenenSurum);
export type AdresEkleGovdesi = z.input<typeof adresEkleGovdesi>;
export const adresGuncelleGovdesi = adresKimligi.extend(beklenenSurum);
export type AdresGuncelleGovdesi = z.input<typeof adresGuncelleGovdesi>;
export const adresKaldirGovdesi = z.object(beklenenSurum);
export type AdresKaldirGovdesi = z.input<typeof adresKaldirGovdesi>;

export const adresSemasi = z.object({
  id: z.number().int().positive(),
  firmaId: z.number().int().positive(),
  tur: adresTuru,
  ad: z.string(),
  adres: z.string().nullable(),
  ilce: z.string().nullable(),
  il: z.string().nullable(),
  postaKodu: z.string().nullable(),
  enlem: z.number().nullable(),
  boylam: z.number().nullable(),
  olusturma: zamanSemasi,
  guncelleme: zamanSemasi.nullable(),
});
export type Adres = z.output<typeof adresSemasi>;

// Kart ve adresleri birlikte: ayrıntı okuması ve adres komutları bunu döner (adres yazması kartın sürümünü artırır).
export const firmaAyrintiCevabi = z.object({ firma: firmaSemasi, adresler: z.array(adresSemasi).max(ADRES_SINIRI) });
export type FirmaAyrintiCevabi = z.output<typeof firmaAyrintiCevabi>;

// ad null: kayıtlı kod ağaçta yok (silinmiş hammadde ailesi gibi); ekran "listede yok" der.
export const firmaKategorisiSemasi = z.object({ tur: kategoriTuru, kod: z.string(), ad: z.string().nullable(), aciklama: z.string().nullable(), aktif: z.boolean() });
export type FirmaKategorisi = z.output<typeof firmaKategorisiSemasi>;
export const sektorSemasi = z.object({ kod: z.string(), ad: z.string(), aktif: z.boolean() });
export type Sektor = z.output<typeof sektorSemasi>;
export const siniflandirmaCevabi = z.object({
  kategoriler: z.array(firmaKategorisiSemasi),
  sektorler: z.array(sektorSemasi),
  faaliyetTurleri: z.array(faaliyetTuru),
  // Tedarikçi ve "ikisi" türündeki firmada en az bir faaliyet türü zorunludur; ekran bunu işaretler.
  faaliyetZorunlu: z.boolean(),
  surum: surumSemasi,
});
export type SiniflandirmaCevabi = z.output<typeof siniflandirmaCevabi>;
export const kategoriDugumuSemasi = z.object({ tur: kategoriTuru, kod: z.string(), ad: z.string(), ustAd: z.string(), aktif: z.boolean() });
export const siniflandirmaSecenekleriCevabi = z.object({
  // false: kategori listesi bu sunucuda okunamadı (Malzemeler bağlı değil); kayıt reddedilir.
  agacVar: z.boolean(),
  kategoriler: z.array(kategoriDugumuSemasi),
  sektorler: z.array(sektorSemasi),
});
export type SiniflandirmaSecenekleriCevabi = z.output<typeof siniflandirmaSecenekleriCevabi>;
// Liste satırının özeti: ilk kategoriler adıyla ve toplam sayı (ekran ilk ikisini ve "+N" gösterir).
export const kategoriOzetiSemasi = z.object({
  ilkler: z.array(z.object({ tur: kategoriTuru, kod: z.string(), ad: z.string().nullable() })),
  toplam: z.number().int().nonnegative(),
});

export const firmaSatiri = firmaSemasi.pick({
  id: true, kod: true, ad: true, tur: true, fason: true, vergiNo: true, il: true, aktif: true, logoCariKodu: true, logoKayitNo: true,
}).extend({
  adresSayisi: z.number().int().nonnegative(),
  koordinatli: z.boolean(),
  // Sunucu her zaman yazar; isteğe bağlı olması alandan önce yazılmış istemci örneklerini kırmamak içindir.
  kategoriOzeti: kategoriOzetiSemasi.optional(),
  // Yalnız liste ucunda: kaydı açan ve son düzenleyen (5047).
  iz: kayitIziSemasi.optional(),
});
export type FirmaSatiri = z.output<typeof firmaSatiri>;

export const firmaListeSorgusu = z.object({
  ...listeSorguAlanlari(['ad', 'kod', 'tur', 'il', 'adres']),
  ara: z.string().trim().max(100).optional(),
  // musteri ya da tedarikci süzgeci "ikisi" türünü de kapsar; ikisi yalnız ikisi'ni getirir.
  tur: firmaTuru.optional(),
  fason: mantiksal,
  aktif: mantiksal,
  // 4466: "tür|kod" (hizmet|isil) ve sektör kodu; desen dışı değer 400.
  kategori: z.string().regex(KATEGORI_SUZGECI_DESENI, 'Kategori süzgeci geçersiz.').optional(),
  sektor: sektorKodu.optional(),
});
export type FirmaListeSorgusu = z.input<typeof firmaListeSorgusu>;
export const firmaListesiCevabi = listeCevapSemasi(firmaSatiri);
export type FirmaListesiCevabi = z.output<typeof firmaListesiCevabi>;

// 5360: Firmalar sayfasının bütün listesi; süzme, arama ve sıralama istemcidedir. Alan listesi kapalıdır (strict): açık adres, not, vade,
// para birimi ve finans rakamı girmez. toplam sınırı aşan kaydı söyler; ekran bulunmayan aramada "yok" demez.
export const FIRMA_LISTESI_SINIRI = 5000;
export const firmaKaydi = z.strictObject({
  ...firmaSemasi.pick({
    id: true, kod: true, ad: true, tur: true, fason: true, vergiNo: true, il: true, aktif: true, logoCariKodu: true, logoKayitNo: true, telefon: true, ePosta: true,
  }).shape,
  musteriSinifi: musteriSinifi.nullable(),
  // Logo'ya bağlanırken bırakılan bütün kodlar, son bırakılan önde; arama onları da bulur (3473).
  eskiKodlar: z.array(z.string()),
  // ad null: kod kategori ağacında yok.
  kategoriler: z.array(z.strictObject({ tur: kategoriTuru, kod: z.string(), ad: z.string().nullable() })),
  sektorler: z.array(z.strictObject({ kod: z.string(), ad: z.string() })),
  iz: kayitIziSemasi.optional(),
});
export type FirmaKaydi = z.output<typeof firmaKaydi>;
export const firmaKayitlariCevabi = z.strictObject({ firmalar: z.array(firmaKaydi).max(FIRMA_LISTESI_SINIRI), toplam: z.number().int().nonnegative() });
export type FirmaKayitlariCevabi = z.output<typeof firmaKayitlariCevabi>;

// Kayıt akışlarındaki seçim kutusu: yalnız aktif firmalar; varsayılan para birimi ve vade yeni belgeye öneridir (FNS-52).
export const firmaSecimSorgusu = z.object({
  ara: z.string().trim().max(100).prefault(''),
  tur: firmaTuru.optional(),
  // 4764: goster her satıra Logo CRM durumunu ekler; var yalnız CRM'i olanları getirir. Verilmezse durum hiç okunmaz.
  crm: z.enum(['goster', 'var']).optional(),
});
// bilinmiyor "yok" değildir: durum hiç okunmamış, okuma kapalı ya da cari yeni olabilir.
export const FIRMA_CRM_DURUMLARI = ['var', 'yok', 'cari-yok', 'bilinmiyor'] as const;
export type FirmaCrmDurumu = (typeof FIRMA_CRM_DURUMLARI)[number];
export const firmaSecimSatiri = firmaSemasi.pick({ id: true, kod: true, ad: true, tur: true, paraBirimi: true, vadeGunu: true })
  .extend({ logoCrm: z.enum(FIRMA_CRM_DURUMLARI).optional() });
export const firmaSecimCevabi = z.object({
  firmalar: z.array(firmaSecimSatiri).max(FIRMA_ARAMA_SINIRI),
  crm: z.object({
    // Dolu ise durumlar gösterilemiyor (ayar kapalı ya da hiç okunmadı) ve bütün firmalar "bilinmiyor"dur.
    neden: z.string().nullable(),
    sonOkuma: zamanSemasi.nullable(),
    // Süzgecin gizlediği, durumu bilinmeyen firma sayısı; süzgeç kapalıyken null.
    bilinmeyen: z.number().int().nonnegative().nullable(),
  }).optional(),
});
export type FirmaSecimCevabi = z.output<typeof firmaSecimCevabi>;

// 4707: Türkiye haritasında duran firmalar. Alan listesi kapalıdır (strict): açık adres, telefon, e-posta ve vergi no haritaya gitmez.
// Konum firma kartının merkezi, yoksa ilk koordinatlı adresidir; ikisi de yoksa null (ekran il merkezine "yaklaşık" koyar).
export const HARITA_FIRMA_SINIRI = 5000;
export const haritaFirmasi = z.strictObject({
  id: z.number().int().positive(),
  ad: z.string(),
  tur: firmaTuru,
  fason: z.boolean(),
  il: z.string().nullable(),
  ilce: z.string().nullable(),
  yurtDisi: z.boolean(),
  enlem: z.number().nullable(),
  boylam: z.number().nullable(),
});
export type HaritaFirmasi = z.output<typeof haritaFirmasi>;
// toplam: sınırı aşan kayıtta listeye sığmayan firma sessizce kaybolmaz.
export const firmaHaritasiCevabi = z.strictObject({ firmalar: z.array(haritaFirmasi).max(HARITA_FIRMA_SINIRI), toplam: z.number().int().nonnegative() });
export type FirmaHaritasiCevabi = z.output<typeof firmaHaritasiCevabi>;

// Tedarikçi karnesi (1259 c, 1260 a). Karnenin sahibi Müşteri-Tedarikçi'dir; satın alma teslimi, Kalite Merkezi lot kararını kendi
// işlemi içinde olay olarak iter (disari.ts), çünkü Müşteri-Tedarikçi onları ithal ederse modül döngüsü olur (ADR 0006).
// Az alım yapılan tedarikçide kısa dönem anlamlı veri vermez; puan her gün kayan son 12 ayla hesaplanır.
export const KARNE_DONEM_AYI = 12;
export const TESLIM_TOLERANS_GUNU = 2;
export const KARNE_EN_AZ_TESLIM = 3;
export const KARNE_EN_AZ_LOT = 3;
export const KARNE_SINIFLARI = ['A', 'B', 'C', 'D'] as const;
export const KARNE_SINIF_ALT_SINIRLARI = { A: 90, B: 75, C: 60, D: 0 } as const;
export const HIZMET_PUANI_EN_AZ = 1;
export const HIZMET_PUANI_EN_COK = 5;
export const KARNE_OLAY_KAYNAKLARI = ['satin-alma', 'kalite-merkezi', 'uretim-emirleri'] as const;
// Kalite lot başına sayılır: hammadde kg ve metreyle gelir, adet tabanlı PPM orada anlamsızdır.
export const LOT_KARARLARI = ['kabul', 'sartli_kabul', 'hatali_kabul', 'red', 'iade'] as const;
export const LOT_KARAR_PUANI = { kabul: 1, sartli_kabul: 0.5, hatali_kabul: 0.5, red: 0, iade: 0 } as const;
export const YILLIK_KARNE_SINIRI = 50;
export const HIZMET_PUANI_SINIRI = 100;

// Karne hesap sürümü 2 (2456, 2403 a): yedi bileşen, her biri 0-100. Ağırlıklar sürümlü tabloda tutulur; değiştiren yalnız yönetici
// (2456-2 c), her değişiklik yeni sürümdür ve eski yıllık karneler kendi sürümüyle kalır. Verisi olmayan bileşen null'dır ve ağırlığı
// öteki bileşenlere oranla dağılır (sıfır uydurulmaz).
export const KARNE_BILESENLERI = ['lot', 'ppm', 'zamaninda', 'tam', 'teklif', 'satinAlma', 'kalite'] as const;
export const KARNE_BILESEN_GRUPLARI = { lot: 'kalite', ppm: 'kalite', zamaninda: 'teslim', tam: 'teslim', teklif: 'teslim', satinAlma: 'elle', kalite: 'elle' } as const;
export const OTOMATIK_AGIRLIK_SIFIR = 'Otomatik bileşenlerin (lot, PPM, zamanında, tam, teklif) toplam ağırlığı 0 olamaz.';
export type KarneBilesenGrubu = (typeof KARNE_BILESEN_GRUPLARI)[keyof typeof KARNE_BILESEN_GRUPLARI];
// Elle puan türü: satın alma değerlendirmesi (satin-alma.yaz) ve Kalite değerlendirmesi / tedarikçi denetimi (kalite-merkezi.onayla, 2456-3 a).
export const ELLE_PUAN_TURLERI = ['satin-alma', 'kalite'] as const;
export const KARNE_AGIRLIK_GECMISI_SINIRI = 50;
export const KARNE_ONCEKI_DONEM_GUNU = 91;
export const DEGERLENDIRME_SINIRI = 2000;

export const karneSinifi = z.enum(KARNE_SINIFLARI);
export type KarneSinifi = z.output<typeof karneSinifi>;
export const karneOlayKaynagi = z.enum(KARNE_OLAY_KAYNAKLARI);
export type KarneOlayKaynagi = z.output<typeof karneOlayKaynagi>;
export const lotKarari = z.enum(LOT_KARARLARI);
export const karneBileseni = z.enum(KARNE_BILESENLERI);
export type KarneBileseni = z.output<typeof karneBileseni>;
export const ellePuanTuru = z.enum(ELLE_PUAN_TURLERI);
export type EllePuanTuru = z.output<typeof ellePuanTuru>;
export type LotKarari = z.output<typeof lotKarari>;

// Olay kaynak ve anahtarıyla tektir: aynı kaydın sonraki kararı (lot NCR'den iadeye döndü gibi) öncekinin yerine geçer,
// geçmişi geri doldurma da tekrar güvenlidir.
const olayOrtak = {
  kaynak: karneOlayKaynagi,
  anahtar: z.string().trim().min(1).max(120),
  firmaId: z.number().int().positive(),
  zaman: zamanSemasi,
};
export const teslimOlayi = z.object({
  ...olayOrtak,
  tur: z.literal('teslim'),
  termin: tarihSemasi,
  teslimGunu: tarihSemasi,
  // Eksik teslim zamanında sayılmaz; satırın kalanı geldiğinde aynı anahtarla yeni olay yazılır.
  tam: z.boolean(),
});
export const lotOlayi = z.object({ ...olayOrtak, tur: z.literal('lot'), karar: lotKarari });
export const karneOlayi = z.discriminatedUnion('tur', [teslimOlayi, lotOlayi]);
export type TeslimOlayi = z.output<typeof teslimOlayi>;
export type LotOlayi = z.output<typeof lotOlayi>;
export type KarneOlayi = z.input<typeof karneOlayi>;

export const hizmetPuaniGovdesi = z.object({
  puan: z.number().int().min(HIZMET_PUANI_EN_AZ, 'Puan 1 ile 5 arasındadır.').max(HIZMET_PUANI_EN_COK, 'Puan 1 ile 5 arasındadır.'),
  not: istegeBagli(500),
});
export type HizmetPuaniGovdesi = z.input<typeof hizmetPuaniGovdesi>;
// Yıllık karne o anki kayan puanın kaydıdır (ISO 9001 8.4.1 kaydı); puanı sunucu hesaplar, gövde yalnız yılı ve notu taşır.
export const yillikKarneGovdesi = z.object({
  yil: z.number().int().min(2000, 'Yıl geçersiz.').max(2100, 'Yıl geçersiz.'),
  not: istegeBagli(1000),
});
export type YillikKarneGovdesi = z.input<typeof yillikKarneGovdesi>;

const yuzluk = z.number().min(0).max(100).nullable();
const agirlikDegeri = z.number().int().min(0, 'Ağırlık 0-100 arasındadır.').max(100, 'Ağırlık 0-100 arasındadır.');
export const karneAgirliklari = z.object(Object.fromEntries(KARNE_BILESENLERI.map((b) => [b, agirlikDegeri])) as Record<KarneBileseni, typeof agirlikDegeri>);
export type KarneAgirliklari = z.output<typeof karneAgirliklari>;
// etkinAgirlik: bu firmada verisi olan bileşenler arasında dağıtılmış ağırlık (yüzde); değer null ise null.
export const karneBilesenSatiri = z.object({ anahtar: karneBileseni, deger: yuzluk, agirlik: agirlikDegeri, etkinAgirlik: yuzluk });
export type KarneBilesenSatiri = z.output<typeof karneBilesenSatiri>;
export const karneOzetiSemasi = z.object({
  firmaId: z.number().int().positive(),
  donemBasi: tarihSemasi,
  donemSonu: tarihSemasi,
  // zamaninda: termin + tolerans içindeki teslim (tam olsun olmasın, sürüm 2); tam: tam teslim sayısı; oran zamanında yüzdesidir.
  teslim: z.object({ toplam: z.number().int().nonnegative(), zamaninda: z.number().int().nonnegative(), tam: z.number().int().nonnegative(), oran: yuzluk }),
  kalite: z.object({ lot: z.number().int().nonnegative(), kararlar: z.partialRecord(lotKarari, z.number().int().nonnegative()), puan: yuzluk }),
  // hizmet: satın alma değerlendirmesi; kaliteDegerlendirmesi: Kalite'nin 1-5 puanı. Puan (p-1) x 25 ile 0-100'dür.
  hizmet: z.object({ sayi: z.number().int().nonnegative(), ortalama: z.number().min(1).max(5).nullable(), puan: yuzluk }),
  kaliteDegerlendirmesi: z.object({ sayi: z.number().int().nonnegative(), ortalama: z.number().min(1).max(5).nullable(), puan: yuzluk }),
  bilesenler: z.array(karneBilesenSatiri).length(KARNE_BILESENLERI.length),
  // Grup puanı: grubun verisi olan bileşenlerinin kendi ağırlıklarıyla ortalaması; matrisin özet görünümü içindir, toplam puana ayrıca katılmaz.
  gruplar: z.object({ kalite: yuzluk, teslim: yuzluk, elle: yuzluk }),
  hesapSurumu: z.number().int().min(1),
  puan: yuzluk,
  sinif: karneSinifi.nullable(),
  // Teslim ya da lot en az sayının altındaysa sınıf verilmez; puan varsa "az veri" ile gösterilir.
  yetersizVeri: z.boolean(),
});
export type KarneOzeti = z.output<typeof karneOzetiSemasi>;

export const yillikKarneSemasi = z.object({
  id: z.number().int().positive(),
  firmaId: z.number().int().positive(),
  yil: z.number().int(),
  teslimOrani: yuzluk,
  kalitePuani: yuzluk,
  hizmetPuani: yuzluk,
  puan: yuzluk,
  sinif: karneSinifi.nullable(),
  not: z.string().nullable(),
  degerlendiren: z.string(),
  olusturma: zamanSemasi,
  // Sürüm 2 öncesi kayıtlarda boştur (40/40/20 hesabı).
  hesapSurumu: z.number().int().min(1).nullable(),
  bilesenler: z.array(karneBilesenSatiri).nullable(),
});
export type YillikKarne = z.output<typeof yillikKarneSemasi>;

export const hizmetPuaniSemasi = z.object({
  id: z.number().int().positive(),
  puan: z.number().int().min(HIZMET_PUANI_EN_AZ).max(HIZMET_PUANI_EN_COK),
  tur: ellePuanTuru,
  not: z.string().nullable(),
  giren: z.string(),
  olusturma: zamanSemasi,
});
export type HizmetPuani = z.output<typeof hizmetPuaniSemasi>;

// 5579: son 12 ayda giriş kontrolü biten, adetle gelen lotların hatalı parça oranı (milyonda). Kilo ya da metreyle gelen lot girmez; adetli
// lot yoksa null. Bilgidir, karne puanına katılmaz.
export const hataliParcaSemasi = z.object({
  lot: z.number().int().positive(), gelen: z.number().positive(), hatali: z.number().nonnegative(), milyonda: z.number().int().nonnegative(),
});
export type HataliParca = z.output<typeof hataliParcaSemasi>;

export const karneCevabi = z.object({
  karne: karneOzetiSemasi,
  hataliParca: hataliParcaSemasi.nullable(),
  yillikKarneler: z.array(yillikKarneSemasi).max(YILLIK_KARNE_SINIRI),
  hizmetPuanlari: z.array(hizmetPuaniSemasi).max(HIZMET_PUANI_SINIRI),
});
export type KarneCevabi = z.output<typeof karneCevabi>;

// Ağırlık sürümü (2456-2 c): değiştiren yönetici ve gerekçe kayıtlıdır; başlangıç sürümünü göç yazar (değiştiren boş).
export const karneAgirlikSurumu = z.object({
  surum: z.number().int().min(1),
  agirliklar: karneAgirliklari,
  gerekce: z.string(),
  degistiren: z.string().nullable(),
  olusturma: zamanSemasi,
});
export type KarneAgirlikSurumu = z.output<typeof karneAgirlikSurumu>;
export const karneAgirlikCevabi = z.object({
  gecerli: karneAgirlikSurumu,
  gecmis: z.array(karneAgirlikSurumu).max(KARNE_AGIRLIK_GECMISI_SINIRI),
});
export type KarneAgirlikCevabi = z.output<typeof karneAgirlikCevabi>;
// Sürüm denetimi: istemci okuduğu geçerli sürümü gönderir; arada başkası değiştirdiyse çakışma döner.
export const karneAgirlikGovdesi = z.object({
  surum: z.number().int().min(1),
  agirliklar: karneAgirliklari,
  gerekce: z.string().trim().min(1, 'Gerekçe yazın.').max(500, 'En çok 500 karakter.'),
}).refine((g) => KARNE_BILESENLERI.reduce((t, b) => t + g.agirliklar[b], 0) === 100, { message: 'Ağırlıkların toplamı 100 olmalı.', path: ['agirliklar'] })
  // Otomatik toplamı 0 olan sürüm bütün karne puanlarını sessizce null yapar (elle puan tek başına puan vermez; 2474).
  .refine((g) => KARNE_BILESENLERI.some((b) => KARNE_BILESEN_GRUPLARI[b] !== 'elle' && g.agirliklar[b] > 0), {
    message: OTOMATIK_AGIRLIK_SIFIR, path: ['agirliklar'],
  });
export type KarneAgirlikGovdesi = z.input<typeof karneAgirlikGovdesi>;

// Değerlendirme matrisi: aktif tedarikçi ve "ikisi" türündeki firmaların karnesi; öncekiPuan aynı ağırlıklarla 91 gün önceki kayan karne.
export const degerlendirmeSatiri = z.object({
  firmaId: z.number().int().positive(),
  kod: z.string().nullable(),
  ad: z.string(),
  fason: z.boolean(),
  karne: karneOzetiSemasi,
  hataliParca: hataliParcaSemasi.nullable(),
  oncekiPuan: yuzluk,
});
export type DegerlendirmeSatiri = z.output<typeof degerlendirmeSatiri>;
export const degerlendirmeCevabi = z.object({
  satirlar: z.array(degerlendirmeSatiri).max(DEGERLENDIRME_SINIRI),
  agirliklar: karneAgirlikSurumu,
  // Sınırı aşan tedarikçi sayısı varsa true; ekran "ilk N" yazar.
  kesildi: z.boolean(),
});
export type DegerlendirmeCevabi = z.output<typeof degerlendirmeCevabi>;

// Logo'dan cari arama ve alma (2118; kararlar 2118-1 a, 2118-2 a, 2118-3 a). Arama ve tek cari okuması köprüyü transaction dışında
// çağırır; alma ve bağlama komutu köprüye gitmez, aynı kişinin son aramasında görülen cariyi kullanır (süresi dolduysa yeniden aranır).
export const LOGO_CARI_ARAMA_EN_COK = 100;
// mesgul: Logo'nun sırası ya da kişinin dakikalık araması dolu; istek gitmedi (5360, 4463 korumaları).
export const LOGO_CARI_DURUMLARI = ['tamam', 'kapali', 'ortam-degiskeni-yok', 'hata', 'mesgul'] as const;
// Eşleşme sırası: Logo kayıt numarası, Logo cari kodu, firma kodu, vergi numarası (2118-2 a: eşleşen varsa yeni kart açılmaz).
export const LOGO_CARI_ESLESME_NEDENLERI = ['kayit-no', 'cari-kodu', 'kod', 'vergi-no'] as const;

const logoKodu = z.string().trim().min(1, 'Logo cari kodu boş olamaz.').max(40, 'En çok 40 karakter.');
export const logoCariAramaSorgusu = z.object({
  q: z.string().trim().min(LOGO_CARI_ARAMA_EN_AZ, `En az ${LOGO_CARI_ARAMA_EN_AZ} karakter yazın.`).max(LOGO_CARI_ARAMA_EN_COK),
});
export type LogoCariAramaSorgusu = z.input<typeof logoCariAramaSorgusu>;
export const logoCariSorgusu = z.object({ kod: logoKodu });
export type LogoCariSorgusu = z.input<typeof logoCariSorgusu>;

export const logoCariEslesmesi = z.object({
  firmaId: z.number().int().positive(),
  kod: z.string().nullable(),
  ad: z.string(),
  neden: z.enum(LOGO_CARI_ESLESME_NEDENLERI),
  // Firma Logo'ya bağlı değilse ve cari kodu boş ya da aynıysa bağlanabilir; bağlama yalnız Logo alanlarını yazar.
  baglanabilir: z.boolean(),
  surum: surumSemasi,
});
export type LogoCariEslesmesi = z.output<typeof logoCariEslesmesi>;
// Yeni firma formuna öneri: kod ve Logo cari kodu Logo kodudur (2118-1 a) ve değiştirilemez; kalanını kullanıcı düzeltebilir.
export const logoCariOnerisi = firmaKimligi.pick({
  kod: true, ad: true, tur: true, ulkeKodu: true, vergiNo: true, vergiDairesi: true, adres: true, ilce: true, il: true, postaKodu: true,
  telefon: true, ePosta: true, logoCariKodu: true,
}).extend({ kod: z.string(), logoCariKodu: z.string() });
export type LogoCariOnerisi = z.output<typeof logoCariOnerisi>;
export const logoCariSatiri = z.object({
  logoKayitNo: z.number().int().positive(),
  kod: z.string(),
  ad: z.string().nullable(),
  aktif: z.boolean(),
  vergiNo: z.string().nullable(),
  il: z.string().nullable(),
  telefon: z.string().nullable(),
  eslesme: logoCariEslesmesi.nullable(),
  // Kodu TMI'ye sığmayan (40 karakterden uzun ya da baştaki/sondaki boşluklu) cari alınamaz; ileti nedenini söyler.
  alinamaz: z.string().nullable(),
  oneri: logoCariOnerisi,
  // 4764: saklanan CRM durumu; Logo'ya sorulmaz.
  logoCrm: z.enum(['var', 'yok', 'bilinmiyor']).optional(),
});
export type LogoCariSatiri = z.output<typeof logoCariSatiri>;
const logoCariDurumu = { durum: z.enum(LOGO_CARI_DURUMLARI), ileti: z.string().nullable() };
export const logoCariAramaCevabi = z.object({ ...logoCariDurumu, cariler: z.array(logoCariSatiri).max(LOGO_CARI_SONUC_SINIRI) });
export type LogoCariAramaCevabi = z.output<typeof logoCariAramaCevabi>;
export const logoCariCevabi = z.object({ ...logoCariDurumu, cari: logoCariSatiri.nullable() });
export type LogoCariCevabi = z.output<typeof logoCariCevabi>;

// Formdaki kod ve Logo cari kodu sunucuda Logo koduyla değiştirilir; gövdede başka değer gelse de yazılmaz.
export const logodanFirmaAlGovdesi = firmaKimligi.extend({ logoKodu, benzerOnayi, ...birlikteSiniflandirma });
export type LogodanFirmaAlGovdesi = z.input<typeof logodanFirmaAlGovdesi>;
export const logoyaBaglaGovdesi = z.object({ logoKodu, ...beklenenSurum });
export type LogoyaBaglaGovdesi = z.input<typeof logoyaBaglaGovdesi>;
// 3391-2 a: cari birden fazla CRM satış müşterisine bağlıysa tekliflerde kullanılacak kod; null seçimi kaldırır. Logo'ya yazılmaz.
export const firmaLogoCrmSecGovdesi = z.object({
  kod: z.string().trim().min(1, 'CRM kodu boş olamaz.').max(40, 'En çok 40 karakter.').nullable(),
  ...beklenenSurum,
});
export type FirmaLogoCrmSecGovdesi = z.input<typeof firmaLogoCrmSecGovdesi>;

// 3343: Logo geçişi cariler sekmesi. Seçilen cariler tek komutla işlenir: her biri ayrı ara noktadadır, biri reddedilirse ötekiler sürer
// ve her satırın sonucu ayrı döner. Alma, yeni firma formu açmadan aramadaki öneriyle yapılır; bağlama ve almanın kuralları tek cariyle aynıdır.
export const LOGO_CARI_TOPLU_ISLEMLERI = ['bagla', 'al'] as const;
export const logoCariTopluGovdesi = z.object({
  bagla: z.array(z.object({ logoKodu, firmaId: z.number().int().positive(), ...beklenenSurum })).max(LOGO_CARI_TOPLU_SINIRI),
  al: z.array(z.object({ logoKodu })).max(LOGO_CARI_TOPLU_SINIRI),
}).superRefine((g, b) => {
  const toplam = g.bagla.length + g.al.length;
  if (toplam === 0) b.addIssue({ code: 'custom', message: 'İşlenecek cari seçin.' });
  if (toplam > LOGO_CARI_TOPLU_SINIRI) b.addIssue({ code: 'custom', message: `Bir seferde en çok ${LOGO_CARI_TOPLU_SINIRI} cari işlenir.` });
  const kodlar = [...g.bagla, ...g.al].map((s) => s.logoKodu.toUpperCase());
  if (new Set(kodlar).size !== kodlar.length) b.addIssue({ code: 'custom', message: 'Aynı cari bir kez seçilir.' });
});
export type LogoCariTopluGovdesi = z.input<typeof logoCariTopluGovdesi>;
export const logoCariTopluSonucu = z.object({
  logoKodu: z.string(),
  islem: z.enum(LOGO_CARI_TOPLU_ISLEMLERI),
  tamam: z.boolean(),
  firma: z.object({ id: z.number().int().positive(), kod: z.string().nullable(), ad: z.string() }).nullable(),
  // Reddedilen satırın nedeni; başarılı satırda null.
  ileti: z.string().nullable(),
});
export type LogoCariTopluSonucu = z.output<typeof logoCariTopluSonucu>;
// 3474-1: işlem izinin kimliği; "Son toplu işlem" şeridi ve geri al bununla çalışır.
export const logoCariTopluCevabi = z.object({ islem: z.uuid(), sonuclar: z.array(logoCariTopluSonucu).max(LOGO_CARI_TOPLU_SINIRI) });
export type LogoCariTopluCevabi = z.output<typeof logoCariTopluCevabi>;

// 3474-1: Logo geçişi cariler sekmesi tam listeden çalışır. Liste Logo cari aynasından (saatlik okuma: kod ve ad) gelir ve CORE firmalarıyla
// kod ve Logo cari koduyla eşlenir; vergi numarası aynada yoktur, ön kontrolde her cari Logo'dan okunurken denetlenir.
export const LOGO_CARI_LISTE_DURUMLARI = ['yeni', 'baglanabilir', 'bagli', 'eslesik', 'alinamaz'] as const;
export type LogoCariListeDurumu = (typeof LOGO_CARI_LISTE_DURUMLARI)[number];
export const logoCariListeSorgusu = z.object({
  suzgec: z.enum([...LOGO_CARI_LISTE_DURUMLARI, 'tumu']).prefault('tumu'),
  ara: z.string().trim().min(2, 'En az 2 karakter yazın.').max(100).optional(),
  sayfa: z.coerce.number<number>().int().min(0).max(100_000).prefault(0),
  ...siralamaSorguAlanlari(['logo', 'core']),
});
export type LogoCariListeSorgusu = z.input<typeof logoCariListeSorgusu>;
export const logoCariListeAdayi = z.object({
  firmaId: z.number().int().positive(),
  kod: z.string().nullable(),
  ad: z.string(),
  aktif: z.boolean(),
  neden: z.enum(['cari-kodu', 'kod']),
  // Firma başka bir Logo kaydına bağlı mı (bağlıysa bu cariye bağlanmaz).
  logoyaBagli: z.boolean(),
  baglanabilir: z.boolean(),
  surum: surumSemasi,
});
export type LogoCariListeAdayi = z.output<typeof logoCariListeAdayi>;
export const logoCariListeSatiri = z.object({
  kod: z.string(),
  ad: z.string().nullable(),
  durum: z.enum(LOGO_CARI_LISTE_DURUMLARI),
  // Kodu CORE'a sığmayan carinin nedeni; ötekilerde null.
  alinamaz: z.string().nullable(),
  adaylar: z.array(logoCariListeAdayi).max(10),
});
export type LogoCariListeSatiri = z.output<typeof logoCariListeSatiri>;
const logoCariListeSayilari = z.object({
  tumu: z.number().int(), yeni: z.number().int(), baglanabilir: z.number().int(), bagli: z.number().int(), eslesik: z.number().int(), alinamaz: z.number().int(),
});
export const logoCariListeCevabi = z.object({
  // Logo modülü kurulu değilse false; liste boştur.
  baglanti: z.boolean(),
  okuma: z.object({ acik: z.boolean(), sonOkuma: zamanSemasi.nullable() }),
  sayilar: logoCariListeSayilari,
  suzgec: z.enum([...LOGO_CARI_LISTE_DURUMLARI, 'tumu']),
  uyan: z.number().int(),
  sayfa: z.number().int(),
  sonrakiSayfa: z.number().int().nullable(),
  satirlar: z.array(logoCariListeSatiri).max(LOGO_CARI_SAYFA_BOYU),
  // "Süzgeçtekilerin tümünü seç": süzgece uyan, işlenebilir (yeni ya da bağlanabilir) ilk carilerin kodu ve önerilen işlemi.
  secilebilir: z.array(z.object({ kod: z.string(), islem: z.enum(LOGO_CARI_TOPLU_ISLEMLERI), firmaId: z.number().int().positive().nullable(), surum: surumSemasi.nullable() }))
    .max(LOGO_CARI_TOPLU_SINIRI),
});
export type LogoCariListeCevabi = z.output<typeof logoCariListeCevabi>;

// Ön kontrol: seçilen cariler partiler hâlinde Logo'dan okunur (uç transaction dışında); okunan kart aynı kişinin belleğine yazılır,
// toplu komut köprüye gitmeden onu kullanır. Kodlar virgülle; Logo cari kodunda virgül yok sayılır (VARSAYIM).
export const logoCariKartlariSorgusu = z.object({
  kodlar: z.string().trim().min(1, 'Cari seçin.').max(LOGO_CARI_OKUMA_PARTISI * 41)
    .transform((d) => [...new Set(d.split(',').map((k) => k.trim()).filter((k) => k !== ''))])
    .pipe(z.array(logoKodu).min(1, 'Cari seçin.').max(LOGO_CARI_OKUMA_PARTISI, `Tek istekte en çok ${LOGO_CARI_OKUMA_PARTISI} cari okunur.`)),
});
export type LogoCariKartlariSorgusu = z.input<typeof logoCariKartlariSorgusu>;
export const logoCariKartlariCevabi = z.object({
  ...logoCariDurumu,
  cariler: z.array(logoCariSatiri).max(LOGO_CARI_OKUMA_PARTISI),
  // Logo'da bulunamayan ya da okunamayan cari; ön kontrolde atlanır.
  okunamayan: z.array(z.object({ kod: z.string(), ileti: z.string() })).max(LOGO_CARI_OKUMA_PARTISI),
});
export type LogoCariKartlariCevabi = z.output<typeof logoCariKartlariCevabi>;

// Kişinin son toplu işlemi ("Son toplu işlem" şeridi). Geri al yalnız CORE'da: açılan firma pasife alınır (MT-6), bağlama çözülür.
export const logoCariIslemSatiri = logoCariTopluSonucu.extend({
  geriAlindi: z.boolean(),
  geriIleti: z.string().nullable(),
});
export const logoCariSonIslemCevabi = z.object({
  islem: z.object({
    islem: z.uuid(),
    zaman: zamanSemasi,
    satirlar: z.array(logoCariIslemSatiri).max(LOGO_CARI_TOPLU_SINIRI),
    geriAlinabilir: z.boolean(),
  }).nullable(),
});
export type LogoCariSonIslemCevabi = z.output<typeof logoCariSonIslemCevabi>;
export const logoCariGeriAlGovdesi = z.object({ islem: z.uuid() }).strict();
export type LogoCariGeriAlGovdesi = z.input<typeof logoCariGeriAlGovdesi>;
export const logoCariGeriAlCevabi = z.object({
  geriAlinan: z.number().int(),
  atlanan: z.array(z.object({ logoKodu: z.string(), neden: z.string() })).max(LOGO_CARI_TOPLU_SINIRI),
});
export type LogoCariGeriAlCevabi = z.output<typeof logoCariGeriAlCevabi>;
