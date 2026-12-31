import { belirsizSayi, sayiCoz } from '../../ortak/arayuz/index.ts';

/** Kayıtlı sayı metin kutusuna binlik noktasız ve virgülle gelir: "1250.50" noktayla gelse kendi kaydı iki anlamlı sayılırdı. */
export const kutuMetni = (v: string | number | null | undefined): string => (v === null || v === undefined || v === '' ? '' : String(Number(v)).replace('.', ','));

/** Kutudaki sayı; boş, okunamayan ya da belirsiz yazı null. Okunamayanı `sayiHatasi` durdurur. */
export const kutuSayisi = (metin: string): number | null => { const n = sayiCoz(metin); return n === null || Number.isNaN(n) ? null : n; };

interface Kural { ornek: string; sifir?: boolean; enCok: number; tam?: boolean; ondalik?: number }
const TR = new Intl.NumberFormat('tr-TR');

/** Metin kutusundaki sayının neden gitmeyeceği; boş kutu hata değildir. `sifir`: sıfır geçer. */
export function sayiHatasi(metin: string, { ornek, sifir = false, enCok, tam = false, ondalik }: Kural): string | undefined {
  const t = metin.trim();
  if (belirsizSayi(t)) return tam ? `Noktasız yazın: ${t.replace('.', '')}` : `Nokta belirsiz: ${t.replace('.', '')} ya da ${String(Number(t)).replace('.', ',')} yazın.`;
  const n = sayiCoz(t);
  if (n === null) return undefined;
  // `sayiCoz` boşluğu siler: "2 5" 25 okunurdu; boşluk yalnız binlikleri ayırabilir.
  if (Number.isNaN(n) || (/\d\s+\d/.test(t) && !/^\d{1,3}(\s\d{3})+(,\d+)?$/.test(t))) return `Sayı yazın, ör. ${ornek}.`;
  if (sifir ? n < 0 : n <= 0) return sifir ? 'Eksi olamaz.' : 'Sıfırdan büyük yazın.';
  if (tam && !Number.isInteger(n)) return 'Tam sayı yazın.';
  if (n > enCok) return `En çok ${TR.format(enCok)} yazılır.`;
  if (ondalik !== undefined && Number(n.toFixed(ondalik)) !== n) return `Virgülden sonra en çok ${String(ondalik)} basamak yazın.`;
  return undefined;
}
