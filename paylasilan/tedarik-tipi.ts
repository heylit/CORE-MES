// Kartın tedarik tipi (`g.tedarik`) seçimi: sunucu müşterinin malını bununla ayırır, ekran seçenekleri bununla kurar.
export const MUSTERI_MALZEMESI = 'Müşteri malzemesi';

// Eski kartlar tek metin, yeniler dizi taşır; ikisi de seçim listesi olarak okunur.
export function tedarikSecimi(deger: unknown): string[] {
  const l: unknown[] = Array.isArray(deger) ? deger : [deger];
  return l.filter((x): x is string => typeof x === 'string' && x.trim() !== '');
}

export const musteriMalzemesiMi = (tedarik: unknown): boolean => tedarikSecimi(tedarik).includes(MUSTERI_MALZEMESI);
// Kartın bütün miktarı müşterinindir. Başka yolla birlikte seçilmişse aynı kartta bizim malımız da durur; kart düzeyinde kural uygulanamaz.
export function yalnizMusteriMalzemesiMi(tedarik: unknown): boolean {
  const l = tedarikSecimi(tedarik);
  return l.length > 0 && l.every((x) => x === MUSTERI_MALZEMESI);
}
