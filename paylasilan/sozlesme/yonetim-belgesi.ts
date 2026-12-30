import { z } from 'zod';
import { beklenenSurum, surumSemasi } from '../surum.ts';
import { zamanSemasi } from '../zaman.ts';
import { dosyaOzeti } from './dosya.ts';
import { SISTEM_FORMU_ANAHTARLARI } from '../sistem-formlari.ts';
import { YONETIM_BELGESI_TURLERI, YONETIM_DOSYA_ADI_AZAMI, YONETIM_DOSYA_TURLERI, YONETIM_SURUM_DURUMLARI } from './yonetim-belgesi-sabitleri.ts';

// 4886 D4a: prosedür, talimat ve öteki yönetim belgeleri. Belge kartı ve kâğıttaki revizyonuyla sürümleri. 5680: şirketin form dosyaları da buradadır; dosya PDF, Word, Excel ya da PowerPoint'tir.
const metin = (azami: number) => z.string().trim().min(1, 'Bu alan boş olamaz.').max(azami, `En çok ${String(azami)} karakter.`);
const istege = (azami: number) => z.string().max(azami, `En çok ${String(azami)} karakter.`).nullish().transform((m) => {
  const kirpik = m?.trim();
  return kirpik ? kirpik : null;
});
const kimlik = z.number().int().positive();
const adres = z.coerce.number<number>().int().positive();

export const yonetimIdParametresi = z.object({ id: adres });
export const yonetimSurumParametresi = z.object({ id: adres, surumId: adres });
export const yonetimDosyaSorgusu = z.object({ es: z.literal('1').optional() });

// Kim görür: kısıtlı değilse bütün roller; kısıtlı ve liste boşsa yalnız hazırlayan ve yayımlayan roller.
const KIM_GORUR_EKSIK = 'Kim göreceğini seçin.';
const kitle = { kisitli: z.boolean({ error: KIM_GORUR_EKSIK }), gorenRoller: z.array(kimlik, { error: KIM_GORUR_EKSIK }).max(60) };
export interface YonetimKitlesi { kisitli: boolean; gorenRoller: number[] }

export const yonetimBilgisi = z.object({
  numara: metin(40),
  ad: metin(160),
  tur: z.enum(YONETIM_BELGESI_TURLERI),
  bolumId: kimlik,
  // Kâğıttaki gizlilik yazısı; kimin göreceğini "kisitli" ve rol listesi belirler.
  gizlilik: istege(60),
  kisitli: z.boolean(),
  gorenRoller: z.array(kimlik).max(60),
  gozdenGecirme: z.iso.date().nullable(),
  // Bu belgenin sistemde doldurulan karşılığı; verilmezse kayıtlı bağ kalır.
  sistemFormu: z.enum(SISTEM_FORMU_ANAHTARLARI).nullable().optional(),
});
export type YonetimBilgisi = z.output<typeof yonetimBilgisi>;

const dosya = { ozet: dosyaOzeti, dosyaAdi: metin(YONETIM_DOSYA_ADI_AZAMI) };
// Aynı sürümün öteki dosyası: PDF'in Word'ü ya da Word'ün PDF'i. Hangisinin hangisi olduğunu sunucu içerikten bulur.
const ikinciDosya = { es: z.object(dosya).nullish() };
const surumBilgisi = { revNo: istege(10), revTarihi: z.iso.date().nullable(), neDegisti: istege(500) };

export const yonetimBelgesiEkleGovdesi = z.object({ bilgi: yonetimBilgisi, ...dosya, ...ikinciDosya, ...surumBilgisi });
export const yonetimBilgisiKaydetGovdesi = z.object({ bilgi: yonetimBilgisi, ...beklenenSurum });
export const yonetimSurumuEkleGovdesi = z.object({ ...dosya, ...ikinciDosya, ...surumBilgisi, ...beklenenSurum });
// Dosya verilmezse taslağın dosyası kalır; verilen PDF yalnız PDF'in, verilen Word yalnız Word'ün yerine geçer.
export const yonetimTaslagiGovdesi = z.object({ surumId: kimlik, ...surumBilgisi, dosya: z.object(dosya).nullable(), ...ikinciDosya, ...beklenenSurum });
// Komut görülen sürümü taşır: dosya ya da bilgi bu arada değiştiyse yazılmaz.
export const yonetimSurumGovdesi = z.object({ surumId: kimlik, ...beklenenSurum });
export const yonetimGeriCevirGovdesi = yonetimSurumGovdesi.extend({ neden: metin(500) });
export const yonetimYayimlaGovdesi = yonetimSurumGovdesi.extend({ gozdenGecirme: z.iso.date().nullable() });
export const yonetimKimGorurGovdesi = z.object({ ...kitle, ...beklenenSurum });
export const yonetimKaldirGovdesi = z.object({ neden: metin(500), ...beklenenSurum });

// 5680: hazırlayanın yürürlüğe alması. `kagittan`: prosedür ya da talimatın kâğıtta zaten yürürlükte olduğu beyanı; formda gerekmez.
export const yonetimYururlugeAlGovdesi = yonetimSurumGovdesi.extend({ kagittan: z.boolean() });

// Yükleme tablosunun satırı: her satır ayrı istektir. Dosyasız satır taslak kaydedilir. Ne olacağına kaydetme anında sunucu karar verir.
export const yonetimYukleGovdesi = z.object({
  numara: metin(40), ad: metin(160), tur: z.enum(YONETIM_BELGESI_TURLERI), bolumId: kimlik, ...surumBilgisi, ...kitle,
  dosyalar: z.array(z.object(dosya)).max(2), sistemFormu: z.enum(SISTEM_FORMU_ANAHTARLARI).nullable(),
});
export type YonetimYukleVerisi = z.output<typeof yonetimYukleGovdesi>;
export const yonetimYukleCevabi = z.object({
  // yazilmadi: hiçbir şey değişmedi, nedeni `not`tadır; satır tabloda kalır.
  durum: z.enum(['yururlukte', 'onayda', 'taslak', 'vardi', 'yazilmadi']),
  id: kimlik.nullable(),
  not: z.string().nullable(),
});
export type YonetimYukleCevabi = z.output<typeof yonetimYukleCevabi>;

// Toplu alma: her dosya ayrı istektir, biri ötekini durdurmaz. Kim görür seçimi zorunludur ve yalnız yeni açılan belgeye yazılır.
export const yonetimAlGovdesi = z.object({
  numara: metin(40), ad: metin(160), tur: z.enum(YONETIM_BELGESI_TURLERI), bolumId: kimlik, ...dosya, revNo: istege(10), revTarihi: z.iso.date().nullable(), ...kitle,
});
export type YonetimAlVerisi = z.output<typeof yonetimAlGovdesi>;
export const yonetimAlCevabi = z.object({
  // yeni-surum: belge vardı, değişen dosya taslak sürüm olarak eklendi; belgenin adı ve bölümü değişmedi.
  durum: z.enum(['alindi', 'yeni-surum', 'vardi', 'alinmadi']),
  id: kimlik.nullable(),
  not: z.string().nullable(),
});
export type YonetimAlCevabi = z.output<typeof yonetimAlCevabi>;

const BELGE_DURUMLARI = ['taslak', 'yayinda', 'kaldirildi'] as const;
// Açık taslak yalnız hazırlayabilene ve yayımlayabilene gider.
const acikSurum = z.object({ surumId: z.number().int(), durum: z.enum(['taslak', 'onay-bekliyor']), revNo: z.string().nullable(), revTarihi: z.iso.date().nullable(), ilk: z.boolean(), eksik: z.string().nullable(), geriCevrildi: z.boolean() });
export const yonetimBelgesiSatiri = z.object({
  id: z.number().int(), numara: z.string(), ad: z.string(), tur: z.enum(YONETIM_BELGESI_TURLERI), bolumId: z.number().int(), bolum: z.string(),
  durum: z.enum(BELGE_DURUMLARI), kisitli: z.boolean(), revNo: z.string().nullable(), revTarihi: z.iso.date().nullable(), yayimlandi: zamanSemasi.nullable(),
  gozdenGecirme: z.iso.date().nullable(), gozdenGecirmeGecti: z.boolean(), acik: acikSurum.nullable(), surum: surumSemasi,
  // Listeden indirilen dosya: yürürlükteki sürümün, o yoksa açık taslağın dosyası. `es` aynı sürümün düzenlenebilir hâlidir.
  dosya: z.object({ surumId: z.number().int(), tur: z.enum(YONETIM_DOSYA_TURLERI), es: z.enum(YONETIM_DOSYA_TURLERI).nullable() }).nullable(),
  kagittan: z.boolean(), sistemFormu: z.enum(SISTEM_FORMU_ANAHTARLARI).nullable(),
});
export type YonetimBelgesiSatiri = z.output<typeof yonetimBelgesiSatiri>;
const yetki = z.object({ hazirlar: z.boolean(), yayimlar: z.boolean() });
export const yonetimBelgeleriCevabi = z.object({
  belgeler: z.array(yonetimBelgesiSatiri),
  yetki,
  // Yalnız hazırlayana söylenir; okuyana her zaman true.
  yayimlayanVar: z.boolean(),
});
export type YonetimBelgeleriCevabi = z.output<typeof yonetimBelgeleriCevabi>;

const surumDosyasi = z.object({ ozet: dosyaOzeti, ad: z.string(), boyut: z.number().int().positive(), tur: z.enum(YONETIM_DOSYA_TURLERI) });
export const yonetimSurumu = z.object({
  id: z.number().int(), durum: z.enum(YONETIM_SURUM_DURUMLARI), revNo: z.string().nullable(), revTarihi: z.iso.date().nullable(), neDegisti: z.string().nullable(),
  // Dosyasız taslakta null; dosya eklenmeden onaya gitmez, yürürlüğe girmez.
  dosya: surumDosyasi.nullable(), es: surumDosyasi.nullable(), kagittan: z.boolean(), hazirlayan: z.string().nullable(), hazirlandi: zamanSemasi,
  gonderen: z.string().nullable(), gonderildi: zamanSemasi.nullable(), geriCeviren: z.string().nullable(), geriNeden: z.string().nullable(),
  yayimlayan: z.string().nullable(), adina: z.string().nullable(), yayimlandi: zamanSemasi.nullable(),
});
export type YonetimSurumu = z.output<typeof yonetimSurumu>;
export const yonetimBelgesiAyrintisi = z.object({
  belge: yonetimBelgesiSatiri,
  gizlilik: z.string().nullable(),
  // Rol listesi ve taslak yalnız hazırlayabilene ve yayımlayabilene gider.
  gorenRoller: z.array(z.number().int()),
  kaldirma: z.object({ neden: z.string(), kaldiran: z.string().nullable(), zaman: zamanSemasi }).nullable(),
  // Yeni önce.
  surumler: z.array(yonetimSurumu),
  yetki,
  // Bu belgede kişinin yapabildikleri: açık taslağı onaysız yürürlüğe almak (formda ya da kâğıttan beyanıyla) ve yürürlükten kaldırmak.
  yururlugeAlir: z.enum(['form', 'kagittan']).nullable(),
  kaldirir: z.enum(['form', 'yayimlayan']).nullable(),
  yayimlayanVar: z.boolean(),
});
export type YonetimBelgesiAyrintisi = z.output<typeof yonetimBelgesiAyrintisi>;
// Hiç yayımlanmamış belgenin tek taslağı silinince belge de kalkar.
export const yonetimTaslakSilCevabi = z.object({ belgeSilindi: z.boolean() });

export const yonetimSecenekleriCevabi = z.object({
  bolumler: z.array(z.object({ id: z.number().int(), kod: z.string(), ad: z.string() })),
  // hepGorur: hazırlama ya da yayımlama yetkisi olan rol seçilmese de her belgeyi görür.
  roller: z.array(z.object({ id: z.number().int(), ad: z.string(), hepGorur: z.boolean() })),
});
export type YonetimSecenekleri = z.output<typeof yonetimSecenekleriCevabi>;
