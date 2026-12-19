import { z } from 'zod';
import { beklenenSurum, surumSemasi } from '../surum.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';
import { PAY_TURLERI } from './stok-kontrol-sabitleri.ts';

// 3437: İkame ve alternatifler. Muadil türü: tam (doğrudan), üst (genelde sorunsuz, çoğu zaman pahalı), şartlı (uygulamaya bağlı; açıkça izin ister).
export const MUADIL_TURLERI = ['tam', 'ust', 'sartli'] as const;
export type MuadilTuru = (typeof MUADIL_TURLERI)[number];
export const KAPSAM_TURLERI = ['aile', 'sinif', 'kalite', 'kart'] as const;
export type KapsamTuru = (typeof KAPSAM_TURLERI)[number];

const kod = (n: number) => z.string().trim().min(1).max(n);
const not = z.string().trim().min(1).max(300).nullable();

export const kaliteMuadili = z.object({ kalite: z.string(), muadil: z.string(), tur: z.enum(MUADIL_TURLERI), notu: z.string().nullable(), surum: surumSemasi });
export const durumMuadili = z.object({ durum: z.string(), muadil: z.string(), tur: z.enum(MUADIL_TURLERI), notu: z.string().nullable(), surum: surumSemasi });
export type KaliteMuadili = z.output<typeof kaliteMuadili>;
export type DurumMuadili = z.output<typeof durumMuadili>;

// Boş (null) alan üst kapsamdan miras alınır.
const kuralAlanlari = {
  kaliteAcik: z.boolean().nullable(),
  durumAcik: z.boolean().nullable(),
  sartliAcik: z.boolean().nullable(),
  boyUzunKesilir: z.boolean().nullable(),
  yuzeySerbest: z.boolean().nullable(),
  payTuru: z.enum(PAY_TURLERI).nullable(),
  payDeger: z.number().min(0).max(1000).nullable(),
  payEnAzMm: z.number().min(0).max(1000).nullable(),
  kapali: z.boolean().nullable(),
  gerekce: not,
};

export const alternatifKurali = z.object({
  id: z.number().int(),
  kapsamTuru: z.enum(KAPSAM_TURLERI),
  kapsam: z.string(),
  // Kart kapsamında kartın stok kodu ve adı; kart yoksa null.
  kapsamAdi: z.string().nullable(),
  ...kuralAlanlari,
  gerekce: z.string().nullable(),
  surum: surumSemasi,
  guncelleyen: z.string().nullable(),
  guncelleme: zamanSemasi,
});
export type AlternatifKurali = z.output<typeof alternatifKurali>;

export const alternatifTanimlariCevabi = z.object({
  kurallar: z.array(alternatifKurali),
  kaliteMuadilleri: z.array(kaliteMuadili),
  durumMuadilleri: z.array(durumMuadili),
});
export type AlternatifTanimlariCevabi = z.output<typeof alternatifTanimlariCevabi>;

export const alternatifKuraliKaydetGovdesi = z.object({
  kapsamTuru: z.enum(KAPSAM_TURLERI),
  kapsam: kod(64),
  ...kuralAlanlari,
  // Yeni kuralda yok; var olanı değiştirirken okunan sürüm.
  surum: surumSemasi.optional(),
}).strict();
export type AlternatifKuraliKaydetGovdesi = z.input<typeof alternatifKuraliKaydetGovdesi>;

export const alternatifKuraliParametresi = z.object({ id: z.coerce.number<number>().int().positive() });
export const alternatifKuraliKaldirGovdesi = z.object({ ...beklenenSurum }).strict();

export const kaliteMuadiliKaydetGovdesi = z.object({
  kalite: kod(40), muadil: kod(40), tur: z.enum(MUADIL_TURLERI), notu: not, surum: surumSemasi.optional(),
}).strict();
export const durumMuadiliKaydetGovdesi = z.object({
  durum: kod(60), muadil: kod(60), tur: z.enum(MUADIL_TURLERI), notu: not, surum: surumSemasi.optional(),
}).strict();
export const kaliteMuadiliKaldirGovdesi = z.object({ kalite: kod(40), muadil: kod(40), ...beklenenSurum }).strict();
export const durumMuadiliKaldirGovdesi = z.object({ durum: kod(60), muadil: kod(60), ...beklenenSurum }).strict();
export const alternatifKomutCevabi = z.object({ tamam: z.literal(true) });

// Zarf: bir kartın kabul sınırları ve her sınırın kaynağı (hangi kuraldan geldiği; null varsayılan).
const kaynak = z.object({ kapsamTuru: z.enum(KAPSAM_TURLERI), kapsam: z.string() }).nullable();
const secenek = z.object({ deger: z.string(), tur: z.enum(MUADIL_TURLERI), notu: z.string().nullable() });
export const alternatifZarfi = z.object({
  kapali: z.boolean(),
  gerekce: z.string().nullable(),
  kapaliKaynak: kaynak,
  sartliAcik: z.boolean(),
  sartliKaynak: kaynak,
  // sinir: seçenekler kartta seçilen kabul sınırından (3463); o zaman yalnız listedekiler kabul edilir, kaynak sınırın kapsamıdır.
  kalite: z.object({ istenen: z.string().nullable(), acik: z.boolean(), secenekler: z.array(secenek), kaynak, sinir: z.boolean() }),
  durum: z.object({ istenen: z.string().nullable(), acik: z.boolean(), secenekler: z.array(secenek), kaynak, sinir: z.boolean() }),
  form: z.string().nullable(),
  // Kesit ölçüleri: en az enAz (sınır yoksa istenen), en çok enCok kadar. sinirKaynak: aralık kartta seçildiyse kapsamı.
  olcu: z.array(z.object({ anahtar: z.string(), istenen: z.number(), enAz: z.number(), enCok: z.number(), sinirKaynak: kaynak })),
  pay: z.object({ tur: z.enum(PAY_TURLERI), deger: z.number(), enAzMm: z.number(), kaynak }),
  // Boyda aralık seçildiyse enAz/enCok dolu, uzun boy kuralının yerine geçer.
  boy: z.object({
    anahtar: z.string(), istenen: z.number().nullable(), uzunKesilir: z.boolean(), kaynak,
    enAz: z.number().nullable(), enCok: z.number().nullable(), sinirKaynak: kaynak,
  }).nullable(),
  // Yüzeyde liste seçildiyse (secenekler dolu) yalnız listedekiler kabul edilir; serbest yok sayılır.
  yuzey: z.object({ istenen: z.string().nullable(), serbest: z.boolean(), kaynak, secenekler: z.array(secenek), sinir: z.boolean() }),
});
export type AlternatifZarfi = z.output<typeof alternatifZarfi>;

export const ZARF_SONUCLARI = ['ayni', 'icinde', 'sartli', 'disi'] as const;
export type ZarfSonucu = (typeof ZARF_SONUCLARI)[number];

export const zarfKarti = z.object({
  no: z.number().int(), kod: z.string().nullable(), ad: z.string().nullable(), kalite: z.string().nullable(), durum: z.string().nullable(),
  form: z.string().nullable(), olcu: z.record(z.string(), z.number()), sonuc: z.enum(ZARF_SONUCLARI), nedenler: z.array(z.string()),
});
export type ZarfKarti = z.output<typeof zarfKarti>;

export const kartZarfiParametresi = z.object({ no: z.coerce.number<number>().int().positive() });
export const kartZarfiCevabi = z.object({
  kart: z.object({ no: z.number().int(), kod: z.string().nullable(), ad: z.string().nullable(), aile: z.string().nullable(), sinif: z.string().nullable() }),
  // Hammadde dışı ya da kalitesiz kartta zarf hesaplanmaz.
  zarf: alternatifZarfi.nullable(),
  kartlar: z.array(zarfKarti),
});
export type KartZarfiCevabi = z.output<typeof kartZarfiCevabi>;

// 3463: bir kartın yerine kabul edilen kartlar, tek okuma (talep, satın alma, stok kontrol bunu okur). esdeger: aynı malzemenin başka
// kartı, her zaman kabul; alternatif: kartın kabul sınırına giren kart. Koşullar kullanım yerine ve mamule göre uygulanır (3463-2).
export const KULLANIM_YERLERI = ['talep', 'satin_alma', 'uretim'] as const;
export type KullanimYeri = (typeof KULLANIM_YERLERI)[number];
// 3572 a: secili kartta tek tek eklenen, set alternatif setine uyan kart (alternatif: kuraldan gelen).
export const ALTERNATIF_KART_TURLERI = ['esdeger', 'alternatif', 'secili', 'set'] as const;
export type AlternatifKartTuru = (typeof ALTERNATIF_KART_TURLERI)[number];
export const alternatifKarti = z.object({
  no: z.number().int(),
  kod: z.string().nullable(),
  ad: z.string().nullable(),
  tur: z.enum(ALTERNATIF_KART_TURLERI),
  sonuc: z.enum(['ayni', 'icinde', 'sartli']),
  nedenler: z.array(z.string()),
  // 3572 a: elle eklenen kartın ya da setin türü; eşdeğer ve kuraldan gelende null. Set kaynağında setin kimliği.
  muadilTuru: z.enum(MUADIL_TURLERI).nullable(),
  setId: z.number().int().nullable(),
});
export type AlternatifKarti = z.output<typeof alternatifKarti>;
export interface AlternatifBaglami { kullanimYeri: KullanimYeri; mamulNo?: number | undefined }

// 3463: kabul sınırı (kartta seçilen). Liste niteliğinde izinli değerler ve türleri; ölçüde mm cinsinden alt ve üst.
export const LISTE_NITELIKLERI = ['kalite', 'durum', 'yuzey'] as const;
export const OLCU_NITELIKLERI = ['d', 's', 'a', 'b', 't', 'D', 'h', 'l'] as const;
export const SINIR_NITELIKLERI = [...LISTE_NITELIKLERI, ...OLCU_NITELIKLERI] as const;
export type SinirNiteligi = (typeof SINIR_NITELIKLERI)[number];
const sinirDegeri = z.object({ deger: z.string().trim().min(1).max(60), tur: z.enum(MUADIL_TURLERI) });
export type SinirDegeri = z.output<typeof sinirDegeri>;
const mm = z.number().min(0).max(100000).nullable();
export const kabulSiniri = z.object({
  id: z.number().int(),
  kapsamTuru: z.enum(KAPSAM_TURLERI),
  kapsam: z.string(),
  nitelik: z.enum(SINIR_NITELIKLERI),
  degerler: z.array(sinirDegeri).nullable(),
  alt: z.number().nullable(),
  ust: z.number().nullable(),
  surum: surumSemasi,
});
export type KabulSiniri = z.output<typeof kabulSiniri>;
export const kabulSiniriKaydetGovdesi = z.object({
  kapsamTuru: z.enum(KAPSAM_TURLERI),
  kapsam: kod(64),
  nitelik: z.enum(SINIR_NITELIKLERI),
  degerler: z.array(sinirDegeri).max(40).nullable(),
  alt: mm,
  ust: mm,
  surum: surumSemasi.optional(),
}).strict();
export type KabulSiniriKaydetGovdesi = z.input<typeof kabulSiniriKaydetGovdesi>;
export const kabulSiniriParametresi = z.object({ id: z.coerce.number<number>().int().positive() });
export const kabulSiniriKaldirGovdesi = z.object({ ...beklenenSurum }).strict();

// Eşdeğer kart: aynı malzemenin başka kartı. Bağ aynı tür, form, ölçü anahtarı ve stok biriminde kurulur.
export const esdegerKart = z.object({ no: z.number().int(), kod: z.string().nullable(), ad: z.string().nullable() });
export const esdegerBaglaGovdesi = z.object({ kartNo: z.number().int().positive(), esdegerNo: z.number().int().positive() }).strict();
export const esdegerKaldirGovdesi = z.object({ kartNo: z.number().int().positive() }).strict();


// 3463-1b: grup şablonu; aile, sınıf ve kalite kapsamındaki sınırlar (kart sınırı kartın kendi bölümündedir).
export const grupSinirlariCevabi = z.object({
  siniri: z.array(kabulSiniri),
  // Seçilebilir grup kapsamları ve kapsamdaki hammadde kartı sayısı (iptal dışı).
  kapsamlar: z.array(z.object({ kapsamTuru: z.enum(['aile', 'sinif', 'kalite']), kapsam: z.string(), kart: z.number().int() })),
});
export type GrupSinirlariCevabi = z.output<typeof grupSinirlariCevabi>;

// 3572 a: alternatif seti. Dolu alanların hepsi tutmalı (ve), alanda değerlerden biri yeter (veya); satırı olmayan alan serbest.
// Setler ve kartlar arasında herhangi biri yeter. Sete sonradan açılan uyan kart kendiliğinden girer (K5).
// 3593: işlem (ısıl işlem, kaplama) liste niteliğidir; kartın işlemleri bir dizidir, istenen işlemlerin hepsi kartta olmalı.
// 4089: ölçü toleransı (h9, ISO 2768-f) kartın tek metnidir; listede değerlerden biri ya da Birebir.
// 4280: kartın ayrı standart alanları (kimyasal, mekanik, ölçü, kaplama), UT sınıfı ve sertifika kendi niteliğidir; 'standart' bugünkü
// birleşik listedir (kayit.stds + com.std) ve aynen kalır.
export const SET_LISTE_NITELIKLERI = ['form', 'kalite', 'durum', 'standart', 'yuzey', 'islem', 'tolerans',
  'kimstd', 'mekstd', 'olcustd', 'kaplamastd', 'ut', 'sertifika'] as const;
export const SET_NITELIKLERI = [...SET_LISTE_NITELIKLERI, ...OLCU_NITELIKLERI] as const;
export type SetNiteligi = (typeof SET_NITELIKLERI)[number];
// K5: bu kadar karttan genişi kayıtta "bu kadar geniş olduğunu biliyorum" işareti ister.
export const GENIS_SET_ESIGI = 50;

// 3593 kipleri: boş = bugünkü anlam (listede değerlerden biri, ölçüde en az ve en çok). 'birebir' ana kartın değerini izler (ana değişirse
// set de değişir); 'pay' yalnız ölçüde, ana ölçünün altına ve üstüne mm; 'aralik' ölçüde en az ve en çok (boş ile aynı).
export const SET_KIPLERI = ['birebir', 'pay', 'aralik'] as const;
export type SetKipi = (typeof SET_KIPLERI)[number];
export const setNiteligi = z.object({
  nitelik: z.enum(SET_NITELIKLERI),
  kip: z.enum(SET_KIPLERI).nullable().default(null),
  degerler: z.array(z.string().trim().min(1).max(60)).min(1).max(40).nullable(),
  alt: mm,
  ust: mm,
  payAlt: mm.default(null),
  payUst: mm.default(null),
}).strict();
export type SetNiteligiYazimi = z.output<typeof setNiteligi>;

const kullanimYerleri = z.array(z.enum(KULLANIM_YERLERI)).min(1).max(3).refine((l) => new Set(l).size === l.length, 'Aynı yer iki kez seçilmiş.');

// Uyan kartın setteki durumu (K4): gecer; tekil (kendi satırı geçer); onerilmez (hiçbir yerde gelmez).
export const SET_UYAN_DURUMLARI = ['gecer', 'tekil', 'onerilmez'] as const;
export const setUyanKarti = z.object({
  no: z.number().int(), kod: z.string().nullable(), ad: z.string().nullable(), neden: z.string(),
  // Son 7 günde onaylanan kart.
  yeni: z.boolean(),
  durum: z.enum(SET_UYAN_DURUMLARI),
});
export type SetUyanKarti = z.output<typeof setUyanKarti>;

// 4280 (M1 a): alternatifin sabit koşul türleri. Tür içinde değerlerden biri yeter, türler arasında hepsi tutmalı (VE); koşul yoksa her
// yerde geçerli. Operasyon, bileşenin harcandığı rota adımının operasyon türüdür (metin). Ek işlem notu emirde uyarı olur; onay gerekirse
// geçerli müşteri onayı olmadan seçilemez; bitiş o gün dahildir; miktar sınırı ana kartın stok birimindedir.
export const KOSUL_TURLERI = ['mamul', 'musteri', 'operasyon'] as const;
export type KosulTuru = (typeof KOSUL_TURLERI)[number];
const kimlik = z.number().int().positive().max(2147483647);
export const alternatifKosulu = z.object({
  tur: z.enum(KOSUL_TURLERI),
  mamulNo: kimlik.nullable(),
  firmaId: kimlik.nullable(),
  operasyon: z.string().trim().min(1).max(80).nullable(),
}).strict().refine((k) => (k.tur === 'mamul') === (k.mamulNo !== null) && (k.tur === 'musteri') === (k.firmaId !== null)
  && (k.tur === 'operasyon') === (k.operasyon !== null), 'Koşul türüne göre yalnız kendi değeri girilir.');
export const setKosulu = z.object({
  kosullar: z.array(alternatifKosulu).max(60),
  ekIslem: z.string().trim().min(1).max(120).nullable(),
  onayGerekir: z.boolean(),
  bitis: tarihSemasi.nullable(),
  miktarSiniri: z.number().positive().max(99999999999).nullable(),
}).strict();
export type SetKosulu = z.output<typeof setKosulu>;
export type SetKosuluYazimi = z.input<typeof setKosulu>;
// Okumada koşul satırına görünen ad eklenir (mamul kodu, firma adı, operasyon).
export const setKosuluOkuma = z.object({
  kosullar: z.array(z.object({ tur: z.enum(KOSUL_TURLERI), mamulNo: z.number().int().nullable(), firmaId: z.number().int().nullable(), operasyon: z.string().nullable(), ad: z.string() })),
  ekIslem: z.string().nullable(), onayGerekir: z.boolean(), bitis: z.string().nullable(), miktarSiniri: z.number().nullable(),
});
export type SetKosuluOkuma = z.output<typeof setKosuluOkuma>;
// Müşteri onayı (M2 b: tanım yetkisiyle girilir ve iptal edilir). Özet onay anındaki set özetidir (Risk b2); kapsam sonradan değişmez.
export const alternatifOnayi = z.object({
  id: z.number().int(), setId: z.number().int(), firmaId: z.number().int(), firmaAd: z.string(), mamulNo: z.number().int().nullable(), mamulKod: z.string().nullable(),
  onayNo: z.string(), baslangic: z.string(), bitis: z.string().nullable(), miktarSiniri: z.number().nullable(), ozet: z.string(),
  // b2: alternatifin bugünkü kapsamı (ana kartın değeri dahil) onay anındaki özetten farklı; onay eski özete göredir.
  ozetDegisti: z.boolean(),
  iptalZamani: zamanSemasi.nullable(), surum: z.number().int(),
});
export type AlternatifOnayi = z.output<typeof alternatifOnayi>;

export const alternatifSeti = z.object({
  id: z.number().int(),
  ad: z.string(),
  tur: z.enum(MUADIL_TURLERI),
  sira: z.number().int(),
  kullanimYerleri: z.array(z.enum(KULLANIM_YERLERI)),
  notu: z.string().nullable(),
  nitelikler: z.array(z.object({
    nitelik: z.enum(SET_NITELIKLERI), kip: z.enum(SET_KIPLERI).nullable(), degerler: z.array(z.string()).nullable(),
    alt: z.number().nullable(), ust: z.number().nullable(), payAlt: z.number().nullable(), payUst: z.number().nullable(),
  })),
  genisOnay: z.boolean(),
  // Şimdi hesaplanan uyan kart sayısı ve ilk kartlar (en çok 50).
  uyanSayisi: z.number().int(),
  uyanlar: z.array(setUyanKarti),
  // 4280: koşul ve müşteri onayları (iptal edilenler dahil, yeniden eskiye).
  kosul: setKosuluOkuma,
  // D6a (Risk d3-1): ayrıntı yalnız tanım yazana ya da emirde alternatif seçene; ötekine boş liste ve geçerli onay sayısı.
  onaylar: z.array(alternatifOnayi),
  onaySayisi: z.number().int(),
  // 4089 a: ortak alternatif kartına bağlıysa kartın kimliği ve adı; bağlı set yalnız ortak karttan değişir.
  ortakKart: z.object({ id: z.number().int(), ad: z.string() }).nullable(),
  surum: surumSemasi,
  guncelleme: zamanSemasi,
});
export type AlternatifSeti = z.output<typeof alternatifSeti>;

export const seciliAlternatif = z.object({
  alternatifNo: z.number().int(),
  kod: z.string().nullable(),
  ad: z.string().nullable(),
  // İptal kart listede soluk kalır, seçimde gelmez.
  iptal: z.boolean(),
  onerilmez: z.boolean(),
  tur: z.enum(MUADIL_TURLERI).nullable(),
  sira: z.number().int().nullable(),
  kullanimYerleri: z.array(z.enum(KULLANIM_YERLERI)).nullable(),
  notu: z.string().nullable(),
  // Kartın ayrıca uyduğu setler (K4: tekil satır geçer).
  setler: z.array(z.number().int()),
  // Kuraldan da geliyorsa (Önerilmesin kuraldan geleni susturur).
  kuraldan: z.boolean(),
  surum: surumSemasi,
});
export type SeciliAlternatif = z.output<typeof seciliAlternatif>;

const kartNo = z.number().int().positive().max(2147483647);
const kisaNot = z.string().trim().min(1).max(300).nullable();

export const alternatifSetiKaydetGovdesi = z.object({
  anaNo: kartNo,
  // Yeni sette yok; var olanı değiştirirken kimlik ve okunan sürüm.
  id: kartNo.optional(),
  surum: surumSemasi.optional(),
  ad: z.string().trim().min(1).max(80),
  tur: z.enum(MUADIL_TURLERI),
  kullanimYerleri,
  notu: kisaNot,
  nitelikler: z.array(setNiteligi).min(1).max(SET_NITELIKLERI.length),
  genisOnay: z.boolean(),
  // 4280: gelmezse var olan koşul aynen kalır (yeni sette koşulsuz).
  kosul: setKosulu.optional(),
}).strict();
export type AlternatifSetiKaydetGovdesi = z.input<typeof alternatifSetiKaydetGovdesi>;
export const alternatifSetiParametresi = z.object({ id: z.coerce.number<number>().int().positive() });
export const alternatifSetiKaldirGovdesi = z.object({ ...beklenenSurum }).strict();
export const alternatifOnayiEkleGovdesi = z.object({
  firmaId: kartNo, mamulNo: kartNo.nullable(), onayNo: z.string().trim().min(1).max(40), baslangic: tarihSemasi, bitis: tarihSemasi.nullable(),
  miktarSiniri: z.number().positive().max(99999999999).nullable(),
}).strict().refine((g) => g.bitis === null || g.bitis >= g.baslangic, { message: 'Bitiş başlangıçtan önce olamaz.', path: ['bitis'] });
export type AlternatifOnayiEkleGovdesi = z.input<typeof alternatifOnayiEkleGovdesi>;
export const alternatifOnayiIptalGovdesi = z.object({ ...beklenenSurum }).strict();
export const alternatifOnayiEkleCevabi = z.object({ id: z.number().int() });
// 4280: sihirbazın Koşullar adımındaki seçenekler. Müşteri aramayla (en çok 50), üretim adımları operasyon tipi adlarıyla gelir; mamuller
// istemcinin katalog listesinden seçilir.
export const KOSUL_MUSTERI_EN_COK = 50;
export const kosulSecenekleriSorgusu = z.object({ ara: z.string().trim().max(80).default('') });
export const kosulSecenekleriCevabi = z.object({
  musteriler: z.array(z.object({ id: z.number().int(), ad: z.string(), kod: z.string().nullable() })),
  operasyonlar: z.array(z.string()),
});
export type KosulSecenekleriCevabi = z.output<typeof kosulSecenekleriCevabi>;
// 3593: alternatif kartını aynı form ve ailedeki başka kartlara kopyalar; her hedefte yeni kart açılır (Birebir ve Pay hedefin kendi
// değerini izler). Geniş eşik hedef başına uygulanır.
// Kaynak alternatif kartının ve her hedef malzeme kartının okunan sürümü gelir; biri değiştiyse hiçbiri yazılmaz (3593 S8).
export const alternatifSetiKopyalaGovdesi = z.object({
  surum: surumSemasi,
  hedefler: z.array(z.object({ no: kartNo, surum: surumSemasi }).strict()).min(1).max(200)
    .refine((l) => new Set(l.map((h) => h.no)).size === l.length, 'Aynı kart iki kez seçilmiş.'),
  genisOnay: z.boolean(),
}).strict();
export type AlternatifSetiKopyalaGovdesi = z.input<typeof alternatifSetiKopyalaGovdesi>;
export const alternatifSetiKopyalaCevabi = z.object({
  kopyalar: z.array(z.object({ hedefNo: z.number().int(), id: z.number().int(), uyanSayisi: z.number().int() })),
});
export type AlternatifSetiKopyalaCevabi = z.output<typeof alternatifSetiKopyalaCevabi>;
// 3593: talep ve satın almada seçilebilen alternatif kartı (kullanım yerine göre); özet malzeme kartındaki tek satırla aynıdır.
// 4280 D5: kullanım yerinin bağlamıyla koşul sonucu (gecer, onay-ister, belirsiz); bağlamda geçmeyen kart listeye hiç girmez.
export const KOSUL_SONUCLARI = ['gecer', 'onay-ister', 'belirsiz', 'gecmez'] as const;
export const alternatifKartiSecenegi = z.object({
  id: z.number().int(), ad: z.string(), tur: z.enum(MUADIL_TURLERI), ozet: z.string(), uyanSayisi: z.number().int(),
  kosul: z.object({ sonuc: z.enum(KOSUL_SONUCLARI), nedenler: z.array(z.string()) }).optional(),
});
export type AlternatifKartiSecenegi = z.output<typeof alternatifKartiSecenegi>;
export const alternatifSetiKaydetCevabi = z.object({ id: z.number().int(), tur: z.enum(MUADIL_TURLERI), uyanSayisi: z.number().int() });

// 4089 a (elle bağlama): ortak alternatif kartı bir kez yazılır, malzeme kartlarına elle bağlanır. Bağlı malzemenin alternatif kartı
// ortak kartın içeriğini taşır; ortak kart değişince bağlı her malzemede aynı işlemde değişir. Ayır bağı kaldırır, kart kopya olarak kalır.
export const ortakKartBagi = z.object({
  setId: z.number().int(), anaNo: z.number().int(), kod: z.string().nullable(), ad: z.string().nullable(),
  // Bağlı malzemede şimdi hesaplanan uyan kart sayısı; tür malzemenin kendi kabul sınırına göre (şartlıya dönebilir).
  uyanSayisi: z.number().int(), tur: z.enum(MUADIL_TURLERI),
});
export type OrtakKartBagi = z.output<typeof ortakKartBagi>;
export const ortakAlternatifKarti = z.object({
  id: z.number().int(),
  ad: z.string(),
  tur: z.enum(MUADIL_TURLERI),
  kullanimYerleri: z.array(z.enum(KULLANIM_YERLERI)),
  notu: z.string().nullable(),
  nitelikler: alternatifSeti.shape.nitelikler,
  // 4280 D6b: koşul bağlı her alternatif kartına aynen yazılır; müşteri onayı şartı ortak kartta yoktur (onayGerekir hep false).
  kosul: setKosuluOkuma,
  bagli: z.array(ortakKartBagi),
  surum: surumSemasi,
  guncelleme: zamanSemasi,
});
export type OrtakAlternatifKarti = z.output<typeof ortakAlternatifKarti>;
export const ortakKartlarCevabi = z.object({ kartlar: z.array(ortakAlternatifKarti) });
export type OrtakKartlarCevabi = z.output<typeof ortakKartlarCevabi>;

// 4629: İkame ve alternatifler sayfasının tek listesi. Malzemenin kendi alternatif kartları ve ortak kartlar (bağlı malzemeleriyle) bir arada;
// uyan sayısı kayıtta tutulan sayıdır (setSayilariniTazele), liste için yeniden hesaplanmaz.
export const alternatifListesiSatiri = z.object({
  anahtar: z.string(),
  setId: z.number().int().nullable(),
  ortakKartId: z.number().int().nullable(),
  ad: z.string(),
  tur: z.enum(MUADIL_TURLERI),
  kullanimYerleri: z.array(z.enum(KULLANIM_YERLERI)),
  nitelikler: alternatifSeti.shape.nitelikler,
  uyanSayisi: z.number().int(),
  malzemeler: z.array(z.object({ no: z.number().int(), kod: z.string().nullable(), ad: z.string().nullable(), aktif: z.boolean() })),
});
export type AlternatifListesiSatiri = z.output<typeof alternatifListesiSatiri>;
export const alternatifListesiCevabi = z.object({ alternatifler: z.array(alternatifListesiSatiri) });
export type AlternatifListesiCevabi = z.output<typeof alternatifListesiCevabi>;
export const ortakKartParametresi = z.object({ id: z.coerce.number<number>().int().positive() });
const ortakHedefleri = z.array(z.object({ no: kartNo, surum: surumSemasi }).strict()).min(1).max(200)
  .refine((l) => new Set(l.map((h) => h.no)).size === l.length, 'Aynı kart iki kez seçilmiş.');
export const ortakKartKaydetGovdesi = z.object({
  id: kartNo.optional(),
  surum: surumSemasi.optional(),
  ad: z.string().trim().min(1).max(80),
  tur: z.enum(MUADIL_TURLERI),
  kullanimYerleri,
  notu: kisaNot,
  nitelikler: z.array(setNiteligi).min(1).max(SET_NITELIKLERI.length),
  // Bağlı malzemelerden birinde eşik üstü kart uyarsa işaret ister (K5; hedef başına).
  genisOnay: z.boolean(),
  // 4280 D6b: gelmezse var olan koşul aynen kalır (yeni kartta koşulsuz). onayGerekir true reddedilir.
  kosul: setKosulu.optional(),
  // 4629: yeni ortak kart aynı işlemde bu malzemelere bağlanır (okunan sürümleriyle); biri tutmazsa kart da yazılmaz.
  hedefler: ortakHedefleri.optional(),
}).strict().refine((g) => g.hedefler === undefined || g.id === undefined, { message: 'Bağlanacak malzemeler yalnız yeni ortak kartta gelir.', path: ['hedefler'] });
export type OrtakKartKaydetGovdesi = z.input<typeof ortakKartKaydetGovdesi>;
export const ortakKartKaydetCevabi = z.object({ id: z.number().int(), bagli: z.array(ortakKartBagi) });
export type OrtakKartKaydetCevabi = z.output<typeof ortakKartKaydetCevabi>;
export const ortakKartKaldirGovdesi = z.object({ ...beklenenSurum }).strict();
// Bağla: her hedef malzemenin okunan sürümü gelir; biri değiştiyse ya da biri tutmazsa hiçbiri bağlanmaz.
export const ortakKartBaglaGovdesi = z.object({
  surum: surumSemasi,
  hedefler: ortakHedefleri,
  genisOnay: z.boolean(),
}).strict();
export type OrtakKartBaglaGovdesi = z.input<typeof ortakKartBaglaGovdesi>;
export const ortakKartBaglaCevabi = z.object({ baglar: z.array(ortakKartBagi) });
export type OrtakKartBaglaCevabi = z.output<typeof ortakKartBaglaCevabi>;
export const alternatifSetiAyirGovdesi = z.object({ ...beklenenSurum }).strict();

export const seciliAlternatifKaydetGovdesi = z.object({
  anaNo: kartNo, alternatifNo: kartNo, tur: z.enum(MUADIL_TURLERI), kullanimYerleri, notu: kisaNot, surum: surumSemasi.optional(),
}).strict();
export type SeciliAlternatifKaydetGovdesi = z.input<typeof seciliAlternatifKaydetGovdesi>;
export const onerilmesinGovdesi = z.object({
  anaNo: kartNo, alternatifNo: kartNo, neden: z.string().trim().min(1).max(300), surum: surumSemasi.optional(),
}).strict();
export type OnerilmesinGovdesi = z.input<typeof onerilmesinGovdesi>;
export const seciliAlternatifKaldirGovdesi = z.object({ anaNo: kartNo, alternatifNo: kartNo, ...beklenenSurum }).strict();
export const alternatifSirasiGovdesi = z.object({
  anaNo: kartNo,
  ogeler: z.array(z.object({ tur: z.enum(['set', 'kart']), no: kartNo }).strict()).min(1).max(500),
}).strict();
export type AlternatifSirasiGovdesi = z.input<typeof alternatifSirasiGovdesi>;

// Set penceresindeki canlı sayım: kaydedilmemiş nitelikler (JSON dizisi) için uyan kart sayısı ve ilk kartlar.
export const setOnizlemeSorgusu = z.object({
  nitelikler: z.string().max(8000).transform((metin, ctx) => {
    try { return JSON.parse(metin) as unknown; } catch {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Nitelikler okunamadı.' });
      return z.NEVER;
    }
  }).pipe(z.array(setNiteligi).max(SET_NITELIKLERI.length)),
}).strict();
// 4280 (Risk b4): uymayan yakın kartlar: ana kartla aynı aile ve formda, en az alanı tutmayan ilk 20; neden tutmayan alanlardır.
export const YAKIN_EN_COK = 20;
export const setYakinKarti = z.object({ no: z.number().int(), kod: z.string().nullable(), ad: z.string().nullable(), neden: z.string() });
export const setOnizlemeCevabi = z.object({
  uyanSayisi: z.number().int(), uyanlar: z.array(setUyanKarti), sartli: z.boolean(), hesap: zamanSemasi,
  yakinlar: z.array(setYakinKarti).max(YAKIN_EN_COK),
});
export type SetOnizlemeCevabi = z.output<typeof setOnizlemeCevabi>;

// Kartın Alternatifler bölümü: kendi ve üst kapsamlardan gelen sınırlar, eşdeğerler.
export const kartAlternatifleriCevabi = z.object({
  siniri: z.array(kabulSiniri),
  esdegerler: z.array(esdegerKart),
  // 3572 a: elle tanımlanan setler ve tek tek seçilen (ya da önerilmeyen) kartlar; sıra kullanıcının sırasıdır.
  setler: z.array(alternatifSeti),
  secili: z.array(seciliAlternatif),
  genisEsik: z.number().int(),
  hesap: zamanSemasi,
});
export type KartAlternatifleriCevabi = z.output<typeof kartAlternatifleriCevabi>;
