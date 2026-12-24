import type { YetkinlikAyrintisi } from '#paylasilan/sozlesme/istasyonlar.ts';

// 4967 IS-5: yetkinlik düzeyi 1-5. Sınırı (gözetimle çalışır) sunucu hesaplar, ekran yalnız yazar.
export const DUZEY_SECENEKLERI = ['1', '2', '3', '4', '5'].map((d) => ({ deger: d, baslik: d }));
export const duzeyMetni = (a: Pick<YetkinlikAyrintisi, 'duzey' | 'gozetimle'>): string =>
  (a.duzey === null ? 'Düzey girilmemiş' : `Düzey ${String(a.duzey)}${a.gozetimle ? ', gözetimle çalışır' : ''}`);
