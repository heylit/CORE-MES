import type { RfqDurumu } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import type { RozetTonu, Sekme } from '../../ortak/arayuz/index.ts';

// 3829: RFQ durumlarının ekran adı ve rengi; aşama şeridindeki yeri.
export const RFQ_DURUMU: Record<RfqDurumu, { etiket: string; ton: RozetTonu }> = {
  taslak: { etiket: 'Taslak', ton: 'pasif' },
  degerlendirmede: { etiket: 'Değerlendirmede', ton: 'bilgi' },
  'karar-bekliyor': { etiket: 'Karar bekliyor', ton: 'uyari' },
  go: { etiket: 'GO', ton: 'tamam' },
  'teklife-dondu': { etiket: 'Teklife döndü', ton: 'tamam' },
  'no-go': { etiket: 'NO-GO', ton: 'hata' },
  beklemede: { etiket: 'Beklemede', ton: 'uyari' },
  iptal: { etiket: 'İptal', ton: 'pasif' },
};

export type RfqSekmesi = RfqDurumu | 'tumu';
export const RFQ_SEKMELERI: readonly Sekme<RfqSekmesi>[] = [
  { anahtar: 'tumu', baslik: 'Tümü' },
  // Yalnız bu sürümde oluşabilen durumlar; değerlendirme ve karar gelince sekmeleri de gelir.
  ...(['taslak', 'iptal'] as const)
    .map((d) => ({ anahtar: d, baslik: RFQ_DURUMU[d].etiket })),
];

export const RFQ_ASAMALARI = ['RFQ', 'Ön teknik', 'GO/NO-GO', 'Teklif'] as const;

// Şeritte sıradaki aşama; NO-GO karar aşamasında, iptal bulunduğu aşamada durur (iptalde aşama bilinmez: ilk aşama).
export function rfqSeridi(durum: RfqDurumu): { sira: number; durdu: number | null } {
  switch (durum) {
    case 'taslak': return { sira: 0, durdu: null };
    case 'degerlendirmede': case 'beklemede': return { sira: 1, durdu: null };
    case 'karar-bekliyor': return { sira: 2, durdu: null };
    case 'go': return { sira: 3, durdu: null };
    case 'teklife-dondu': return { sira: 4, durdu: null };
    case 'no-go': return { sira: 2, durdu: 2 };
    case 'iptal': return { sira: 0, durdu: 0 };
  }
}
