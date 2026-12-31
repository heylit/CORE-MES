import { belirsizSayi, sayiCoz } from '../../../../ortak/arayuz/index.ts';

/** Kayıtlı sayı metin kutusuna virgülle yazılır: 52345.125 noktayla gelse iki anlamlı sayılırdı. */
export const kutuMetni = (v: unknown): string => (v === undefined || v === null ? '' : String(v).replace('.', ','));

// "2 5" 25 okunurdu; boşluk yalnız binlikleri ayırabilir.
const boslukluMu = (metin: string) => /\d\s+\d/.test(metin) && !/^[+-]?\d{1,3}(\s\d{3})+([.,]\d+)?$/.test(metin.trim());

/** Metin kutusundaki sayı okunmuyorsa nedeni; boş kutu hata değildir. */
export const okunmuyor = (metin: string, ornek: string): string | null =>
  (belirsizSayi(metin) ? 'Nokta belirsiz: 1000 ya da 1,5 gibi yazın.' : Number.isNaN(sayiCoz(metin)) || boslukluMu(metin) ? `Örnek: ${ornek}` : null);
