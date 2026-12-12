// Özellikten operasyon önerisinin (4406, CAPP K2) zod taşımayan sabitleri: istemci değer olarak ithal eder.

export const KURAL_KOSULLARI = ['tip', 'delik-ld', 'delik-cap-alti', 'delik-cap-ustu', 'dis-adayi', 'ic-radyus-alti', 'pah', 'havsa', 'metin', 'sertifika'] as const;
export type KuralKosulu = (typeof KURAL_KOSULLARI)[number];
export const ESIKLI_KOSULLAR: readonly KuralKosulu[] = ['delik-ld', 'delik-cap-alti', 'delik-cap-ustu', 'ic-radyus-alti'];
export const DEGERLI_KOSULLAR: readonly KuralKosulu[] = ['tip', 'delik-ld', 'metin', 'sertifika'];
// Şekil koşulları 3B modelden okunur; model yoksa "değerlendirilmedi" sayılır (tutmadı değil).
export const SEKIL_KOSULLARI: readonly KuralKosulu[] = ['tip', 'delik-ld', 'delik-cap-alti', 'delik-cap-ustu', 'dis-adayi', 'ic-radyus-alti', 'pah', 'havsa'];
export const KURAL_PARCA_TIPLERI = ['donel', 'prizmatik', 'plaka'] as const;
export const KURAL_DELIK_TURLERI = ['kor', 'gecis', 'hepsi'] as const;
export const KURAL_METIN_EN_KISA = 2;
export const KURAL_METIN_EN_UZUN = 60;
