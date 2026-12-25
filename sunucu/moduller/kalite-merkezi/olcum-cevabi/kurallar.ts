import type { KmOlcumCevabi } from '#paylasilan/sozlesme/kalite-merkezi-olcum-cevabi.ts';

// Ölçen kişi yalnız kendi yazdığına cevap verir; CMM değerini kimse elle yazmamıştır, cevabı kalitenindir.
export const cevaplayabilirMi = (o: { kaynak: 'operator' | 'kalite' | 'cmm'; kisiId: number }, kisi: { id: number; onaylayabilir: boolean }): boolean =>
  kisi.onaylayabilir || (o.kaynak !== 'cmm' && o.kisiId === kisi.id);

export const CEVAP_ILETILERI = {
  yok: 'Ölçüm bulunamadı.',
  beklemiyor: 'Bu ölçüm cevap beklemiyor: cevabı ya da kararı verilmiş.',
  emirKapandi: 'Emir kapandı, ölçüm düşürülemez. Kalite, değerin doğru olduğunu yazıp işi kapatır.',
} as const;

// Kapanmış emrin kaydı değişmez: ölçüm düşürülemez, kalite yalnız "doğru" der.
export const kapaliEmirReddi = (cevap: KmOlcumCevabi, onaylayabilir: boolean): boolean => cevap !== 'dogru' || !onaylayabilir;
