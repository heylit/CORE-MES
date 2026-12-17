import type { GidisatOlcusu } from '#paylasilan/sozlesme/pano.ts';

const sayi = (n: number): string => n.toLocaleString('tr-TR', { maximumFractionDigits: 1 });
export const birimli = (n: number, birim: string): string => (birim === '%' ? `%${sayi(n)}` : birim ? `${sayi(n)} ${birim}` : sayi(n));

// Kıyasın yönü: iyi, kötü ya da yön yok. Veri ya da kıyas değeri yoksa yön de yoktur.
export function kiyasYonu(o: GidisatOlcusu): 'iyi' | 'kotu' | 'notr' {
  if (o.deger === null || o.kiyas === null || o.kiyas.deger === null || o.kiyas.iyiYon === null || o.deger === o.kiyas.deger) return 'notr';
  const artti = o.deger > o.kiyas.deger;
  return artti === (o.kiyas.iyiYon === 'artis') ? 'iyi' : 'kotu';
}
