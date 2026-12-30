import { belirsizSayi, sayiCoz } from '../../../ortak/arayuz/index.ts';
import { yuvarla } from './donustur.ts';

// Metin kutusunda yazılan tutar ve kur. "1.250" iki anlama gelir (bin iki yüz elli ya da 1,25): tahmin edilmez, sorulur.

export const tutarSayisi = (metin: string): number => sayiCoz(metin) ?? 0;

export function tutarHatasi(metin: string): string | null {
  if (metin.trim() === '') return 'Tutarı yazın.';
  if (belirsizSayi(metin)) return 'Nokta belirsiz: 1250 ya da 1,25 gibi yazın.';
  const n = tutarSayisi(metin);
  if (Number.isNaN(n)) return 'Örnek: 12.500,50';
  return yuvarla(n) > 0 ? null : 'Tutar sıfırdan büyük olmalı.';
}

/** Boş bırakılabilen parça (anapara, faiz): boş ve sıfır "yok" demektir. */
export const parcaHatasi = (metin: string): string | null => (metin.trim() === '' || tutarSayisi(metin) === 0 ? null : tutarHatasi(metin));

/** Hesabın gerçek bakiyesi sıfır ve eksi olabilir (kredi kartı). Boş kutu sıfır sayılmaz: hesap sıfıra eşitlenirdi. */
export function bakiyeHatasi(metin: string): string | null {
  if (metin.trim() === '') return 'Hesabın gerçek bakiyesini yazın.';
  if (belirsizSayi(metin)) return 'Nokta belirsiz: 1250 ya da 1,25 gibi yazın.';
  return Number.isNaN(tutarSayisi(metin)) ? 'Örnek: 12.500,50' : null;
}

export function kurHatasi(metin: string): string | null {
  if (metin.trim() === '') return 'Kuru yazın.';
  if (belirsizSayi(metin)) return 'Kuru virgülle yazın: 42,125';
  return tutarSayisi(metin) > 0 ? null : 'Örnek: 42,125';
}

/** Kayıtlı sayı kutuya virgülle yazılır: 42.125 noktayla gelse belirsiz sayılırdı. */
export const kutuMetni = (n: number | null | undefined): string => (n === null || n === undefined ? '' : String(n).replace('.', ','));
