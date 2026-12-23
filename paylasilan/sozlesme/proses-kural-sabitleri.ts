import type { MALZEME_GRUPLARI, TAKIM_SINIFLARI } from './takimhane.ts';

// Özellikten operasyon önerisinin (4406, CAPP K2) zod taşımayan sabitleri: istemci değer olarak ithal eder.

export const KURAL_KOSULLARI = ['tip', 'delik-ld', 'delik-cap-alti', 'delik-cap-ustu', 'dis-adayi', 'ic-radyus-alti', 'pah', 'havsa',
  'cep', 'cep-derinlik-orani', 'kanal', 'cevresel-kanal', 'isleme-yonu', 'serbest-yuzey', 'metin', 'sertifika'] as const;
export type KuralKosulu = (typeof KURAL_KOSULLARI)[number];
export const ESIKLI_KOSULLAR: readonly KuralKosulu[] = ['delik-ld', 'delik-cap-alti', 'delik-cap-ustu', 'ic-radyus-alti', 'cep-derinlik-orani', 'isleme-yonu', 'serbest-yuzey'];
export const DEGERLI_KOSULLAR: readonly KuralKosulu[] = ['tip', 'delik-ld', 'metin', 'sertifika'];
// Şekil koşulları 3B modelden okunur; model yoksa "değerlendirilmedi" sayılır (tutmadı değil).
export const SEKIL_KOSULLARI: readonly KuralKosulu[] = ['tip', 'delik-ld', 'delik-cap-alti', 'delik-cap-ustu', 'dis-adayi', 'ic-radyus-alti', 'pah', 'havsa',
  'cep', 'cep-derinlik-orani', 'kanal', 'cevresel-kanal', 'isleme-yonu', 'serbest-yuzey'];
// İşleme yönü tam sayıdır; bir ya da iki yön her parçada vardır, kural ayırt etmez.
export const KURAL_YON_EN_AZ = 2;
export const KURAL_YON_EN_COK = 12;
export const KURAL_CEP_ORANI_EN_COK = 100;
export const KURAL_PARCA_TIPLERI = ['donel', 'prizmatik', 'plaka'] as const;
export const KURAL_DELIK_TURLERI = ['kor', 'gecis', 'hepsi'] as const;
export const KURAL_METIN_EN_KISA = 2;
export const KURAL_METIN_EN_UZUN = 60;

// Kesme değeri tablosunun kapalı listeleri (4409, CAPP K5). Malzeme grubu ve takım sınıfı takımhanenin kodlarıdır; tutucu ve ölçü ucu kesmez.
export const KESME_MALZEME_GRUPLARI = ['P', 'M', 'K', 'N', 'S', 'H'] as const satisfies readonly (typeof MALZEME_GRUPLARI)[number][];
export const KESME_TAKIM_SINIFLARI = ['matkap', 'rayba', 'freze', 'kesici-uc'] as const satisfies readonly (typeof TAKIM_SINIFLARI)[number][];
export const TAKIM_MALZEMELERI = ['hss', 'karbur', 'kaplamali-karbur', 'seramik', 'cbn', 'pcd'] as const;
export const KESME_ISLEMELERI = ['ayrimsiz', 'kaba', 'finis'] as const;

export type KesmeMalzemeGrubu = (typeof KESME_MALZEME_GRUPLARI)[number];
export type KesmeTakimSinifi = (typeof KESME_TAKIM_SINIFLARI)[number];
export type TakimMalzemesi = (typeof TAKIM_MALZEMELERI)[number];
export type KesmeIslemesi = (typeof KESME_ISLEMELERI)[number];

export const KESME_VC_EN_COK = 5000;
export const KESME_ILERLEME_EN_COK = 10;
export const KESME_CAP_EN_COK = 9999;
export const KESME_KAYNAK_EN_AZ = 3;
export const KESME_KAYNAK_EN_COK = 120;

// Kesici uçta çap parçanındır: satır çap aralığı taşımaz.
export const capliSinif = (s: KesmeTakimSinifi): boolean => s !== 'kesici-uc';
