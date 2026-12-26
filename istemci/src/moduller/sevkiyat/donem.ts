// Sevkiyat listelerinin dönem seçimi ve gün yazıları.
import { gunKaydir } from './bicim.ts';

export const DONEMLER = [
  { kod: 'yakin', ad: 'Son 7 gün ve sonraki 30 gün', aralik: (b: string) => [gunKaydir(b, -7), gunKaydir(b, 30)] },
  { kod: 'hafta', ad: 'Bu hafta', aralik: (b: string) => { const g = haftaGunu(b); return [gunKaydir(b, -g), gunKaydir(b, 6 - g)]; } },
  { kod: 'iki-hafta', ad: 'Sonraki 14 gün', aralik: (b: string) => [b, gunKaydir(b, 14)] },
  { kod: 'tumu', ad: 'Bütün tarihler', aralik: () => ['2000-01-01', '2099-12-31'] },
] as const satisfies readonly { kod: string; ad: string; aralik: (bugun: string) => string[] }[];
export type Donem = (typeof DONEMLER)[number]['kod'];
export const donemAraligi = (d: Donem, bugun: string): [string, string] => {
  const [a, b] = DONEMLER.find((x) => x.kod === d)!.aralik(bugun);
  return [a!, b!];
};

const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const GUN_TAM = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
export const haftaGunu = (iso: string): number => (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;
export const fark = (a: string, b: string): number => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);
export const kisaTarih = (iso: string): string => { const [, a, g] = iso.split('-'); return `${g}.${a}`; };
export const uzunTarih = (iso: string): string => {
  const [y, a, g] = iso.split('-').map(Number);
  return `${g} ${AYLAR[(a ?? 1) - 1]} ${y}, ${GUN_TAM[haftaGunu(iso)]}`;
};
