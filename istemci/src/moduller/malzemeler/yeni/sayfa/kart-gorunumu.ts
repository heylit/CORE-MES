import type { HareketTuru } from '#paylasilan/sozlesme/stok.ts';
import { YENI_KOK } from '../sekmeler.ts';
import { birimli } from './sayilar.ts';

export type SayfaSekmesi = 'ozet' | 'stok' | 'islem' | 'teknik' | 'dosyalar' | 'gecmis';

// Birleşen sekmelerin önceki adresleri: yer imi, e-posta ve öteki modüllerin bağları çalışmaya devam eder.
export const ESKI_SEKMELER: Readonly<Record<string, { sekme: SayfaSekmesi; ad: string }>> = {
  kart: { sekme: 'ozet', ad: 'Genel' }, uretim: { sekme: 'islem', ad: 'Üretim' }, satis: { sekme: 'islem', ad: 'Satış' },
  alternatifler: { sekme: 'teknik', ad: 'Alternatifler' }, degisiklik: { sekme: 'gecmis', ad: 'Değişiklikler' },
};

export const malzemeSayfasiYolu = (kimlik: string, sekme: SayfaSekmesi = 'ozet'): string =>
  `${YENI_KOK}/kart/${encodeURIComponent(kimlik)}${sekme === 'ozet' ? '' : `?sekme=${sekme}`}`;

// Kart sayfasının canlı bölümlerinin ortak girdisi: hangi kart, hangi bilgi görünür, sekmelerin adresi.
export interface KartGorunumu {
  no: number;
  kod: string;
  birim: string;
  tur: string;
  uretilen: boolean;
  stokGorur: boolean;
  izGorur: boolean;
  rotaGorur: boolean;
  emirGorur: boolean;
  siparisGorur: boolean;
  // Alış fiyatı finans okuma yetkisiyle görünür.
  alisGorur: boolean;
  yerYazar: boolean;
  // Stok Merkezi'ni açabilen lot izine bağlantıyla gider.
  stokAcar: boolean;
  // Tesis günü ('GGGG-AA-GG').
  bugun: string;
  yol: (s: SayfaSekmesi) => string;
}

export const HAREKET_ADI: Readonly<Record<HareketTuru, string>> = {
  giris: 'Giriş', cikis: 'Çıkış', transfer: 'Taşıma', sayim_fazla: 'Sayım fazlası', sayim_eksik: 'Sayım eksiği', geri_alma: 'Geri alma',
};
// Yönü belli hareket işaretlidir; taşıma ve geri alma miktarı işaretsizdir.
const HAREKET_ISARETI: Partial<Record<HareketTuru, string>> = { giris: '+', sayim_fazla: '+', cikis: '-', sayim_eksik: '-' };
export const hareketMiktari = (h: { tur: HareketTuru; miktar: string }, birim: string): string => `${HAREKET_ISARETI[h.tur] ?? ''}${birimli(h.miktar, birim)}`;
export const hareketYeri = (h: { kaynakKonumKod: string | null; hedefKonumKod: string | null }): string => [h.kaynakKonumKod, h.hedefKonumKod].filter(Boolean).join(' → ');
