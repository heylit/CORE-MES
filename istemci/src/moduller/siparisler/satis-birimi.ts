import type { TeklifAyrintiCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { miktarMetni } from './gorunum.ts';

// 4341: teklif kaleminde satış birimi. Satırın miktarı ve sürüm fiyatı kalemin birimindedir; satış biriminde girilen hal
// (miktar, katsayı kopyası, girilen fiyat) ayrıca gelir. Ekran, form ve sürüm farkı girilen hali yazar.
type TalepSatiri = TeklifAyrintiCevabi['satirlar'][number];
type SurumFiyati = TeklifAyrintiCevabi['surumler'][number]['fiyatlar'][number];

// Etikette iç içe parantez olmasın: "Set (10)" -> "Set".
export const satisBirimiKisa = (ad: string): string => ad.replace(/\s*\(.*\)\s*$/, '') || ad;

export const kalemMiktarMetni = (s: Pick<TalepSatiri, 'miktar' | 'birim' | 'siparisBirimi'>): string => {
  const temel = `${miktarMetni(s.miktar)}${s.birim ? ` ${s.birim}` : ''}`;
  return s.siparisBirimi === null ? temel : `${miktarMetni(s.siparisBirimi.miktar)} ${s.siparisBirimi.ad} = ${temel}`;
};

// Sürümde girilen fiyat: satış birimli satırda satış biriminde, ötekinde kalemin biriminde.
export const girilenFiyat = (f: Pick<SurumFiyati, 'birimFiyat' | 'birimFiyati'> | undefined): string | null => f?.birimFiyati ?? f?.birimFiyat ?? null;

// İskontolu fiyat sunucuda kalemin birimindedir; satış biriminde katsayıyla gösterilir (miktarla çarpımı aynı tutarı verir).
export function satisIskontolu(iskontoluFiyat: string | null, s: Pick<TalepSatiri, 'siparisBirimi'>): string | null {
  if (iskontoluFiyat === null || s.siparisBirimi === null) return iskontoluFiyat;
  return (Number(iskontoluFiyat) * Number(s.siparisBirimi.katsayi)).toFixed(4);
}
