import type { SevkiyatAlani } from '#paylasilan/sozlesme/stok.ts';

// 5415: sevkiyat alanı her ekranda aynı yazar. Yer, haritadaki karesidir; okunamadıysa yalnız ad kalır.
export const alanMetni = (a: Pick<SevkiyatAlani, 'ad' | 'yer'>): string => (a.yer === null ? a.ad : `${a.ad}, ${a.yer}`);
// Birden çok alan aynı adı taşıyabilir; seçerken kod da görünür.
export const alanSecenegi = (a: Pick<SevkiyatAlani, 'ad' | 'kod' | 'yer'>): string => [a.ad, ...(a.kod === a.ad ? [] : [a.kod]), ...(a.yer === null ? [] : [a.yer])].join(' · ');
export const alanlarMetni = (l: readonly Pick<SevkiyatAlani, 'ad' | 'yer'>[]): string =>
  (l.length === 1 ? alanMetni(l[0]!) : `${String(l.length)} sevkiyat alanı var; açılan pencerede seçin.`);
