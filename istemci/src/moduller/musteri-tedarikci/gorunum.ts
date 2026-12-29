import type { AdresTuru, Firma, MusteriSinifi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import type { RozetTonu, Secenek } from '../../ortak/arayuz/index.ts';

export const ADRES_TURU_ETIKETI = {
  fatura: 'Fatura',
  teslim: 'Teslim',
  sube: 'Şube',
} as const satisfies Record<AdresTuru, string>;

export const LOGO_DURUMU = {
  bekliyor: { etiket: 'Logo: bekliyor', ton: 'uyari' },
  gonderildi: { etiket: 'Logo\'ya bağlı', ton: 'tamam' },
  hata: { etiket: 'Logo: hata', ton: 'hata' },
} as const satisfies Record<NonNullable<Firma['logoGonderimDurumu']>, { etiket: string; ton: RozetTonu }>;

export const ADRES_TURU_SECENEKLERI: readonly Secenek[] = (Object.keys(ADRES_TURU_ETIKETI) as AdresTuru[]).map((t) => ({
  deger: t,
  baslik: ADRES_TURU_ETIKETI[t],
}));

// Plan bedeli sınıfla çarpılır (265 a); boş sınıf 1,0 sayılır.
export const SINIF_ETIKETI = { A: 'A sınıfı', B: 'B sınıfı', C: 'C sınıfı' } as const satisfies Record<MusteriSinifi, string>;
export const SINIF_SECENEKLERI: readonly Secenek[] = (Object.keys(SINIF_ETIKETI) as MusteriSinifi[]).map((s) => ({ deger: s, baslik: SINIF_ETIKETI[s] }));
export const sinifMi = (deger: string): deger is MusteriSinifi => deger in SINIF_ETIKETI;

export const adresTuruMu = (deger: string): deger is AdresTuru => deger in ADRES_TURU_ETIKETI;

// Aynı ad uyarısı (kart 1829): sunucu araması Türkçe harfi ve aksanı sadeleştirerek eşler (arama_sade); karşılaştırma da öyle
// yapılır ki "Çelik A.Ş." ile "celik a.s." aynı ad sayılsın.
export function adSade(ad: string): string {
  return ad.toLocaleLowerCase('tr').replace(/ı/g, 'i').normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim();
}
