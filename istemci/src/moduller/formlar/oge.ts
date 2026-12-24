import type { Oge } from '#paylasilan/sozlesme/formlar.ts';
import { ALAN_TIPI_ADI, KAYNAK_ADI, OGE_BILGISI, bosOge } from './gorunum.ts';

// Form kurarken tek "Tür" listesi: alanın tipi, bağlı alanın kaynağı ve öteki öğeler yan yana durur.
export const TURLER = [
  'metin', 'cok-satir', 'sayi', 'tarih', 'saat', 'secim', 'coklu', 'evet-hayir',
  'is-emri', 'istasyon', 'kisi', 'firma', 'malzeme', 'olcu-aleti',
  'kontrol-maddeleri', 'tablo', 'puan-tablosu', 'faaliyet-tablosu', 'ek', 'imza-kutulari', 'bolum-basligi', 'sabit-metin',
] as const;
export type Tur = (typeof TURLER)[number];
type AlanTuru = keyof typeof ALAN_TIPI_ADI;
type KaynakTuru = keyof typeof KAYNAK_ADI;
const alanMi = (t: string): t is AlanTuru => t in ALAN_TIPI_ADI;
const kaynakMi = (t: string): t is KaynakTuru => t in KAYNAK_ADI;

export const turu = (o: Oge): Tur | 'izgara' => (o.tur === 'alan' ? o.tip : o.tur === 'bagli-alan' ? o.kaynak : o.tur);
export const turAdi = (t: Tur | 'izgara'): string => (alanMi(t) ? ALAN_TIPI_ADI[t] : kaynakMi(t) ? KAYNAK_ADI[t] : OGE_BILGISI[t].ad);

// Anahtar, ad, ipucu ve koşul kalır: doldurulmuş kayıtlar ve sürüm farkı öğeyi anahtarından tanır. Listeler türler arasında taşınır.
export function turCevir(o: Oge, tur: Tur): Oge {
  const ortak = { anahtar: o.anahtar, baslik: o.baslik, ipucu: o.ipucu, ...(o.kosul != null && { kosul: o.kosul }) };
  const zorunlu = 'zorunlu' in o && o.zorunlu === true;
  const cevap = { zorunlu, ...('yarim' in o && o.yarim !== undefined && { yarim: o.yarim }) };
  if (kaynakMi(tur)) return { ...ortak, tur: 'bagli-alan', kaynak: tur, ...cevap };
  const liste = o.tur === 'alan' ? o.secenekler : o.tur === 'kontrol-maddeleri' ? o.maddeler : [];
  if (alanMi(tur)) return { ...ortak, tur: 'alan', tip: tur, ...cevap, birim: tur === 'sayi' && o.tur === 'alan' ? o.birim : null, secenekler: tur === 'secim' || tur === 'coklu' ? liste : [], ...(tur === 'sayi' && o.tur === 'alan' && o.hesap != null && { hesap: o.hesap }) };
  const bos = bosOge(tur);
  if (bos.tur === 'ek') return { ...bos, ...(zorunlu && { zorunlu }), ...ortak };
  return { ...bos, ...(bos.tur === 'kontrol-maddeleri' && liste.length > 0 && { maddeler: liste }), ...ortak } as Oge;
}
