// 5843: üst iş alt parçayı alt iş saymadan alır, alt iş onu sonra ilk parça diye sayar. Diziler alt-parca-dizi-ortak.test.ts dosyasındadır.
import { altParcaDizileri } from './alt-parca-dizi-ortak.test.ts';

const SAYILIR = [
  ['u6 a5', '6/0/0/0'], ['u6 a+5', '1/0/5/0'], ['u6 a+5 kR', '1/0/0/5'], ['u6 a+5 kO', '6/0/0/0'], ['u6 a+3 a+2 kR', '1/0/0/5'],
  ['u6 a+5 G kR', '1/0/0/5'], ['u6 a+5 dk kR', '1/0/0/5'], ['u10+6 a+5 kR u20+6 u30+6', '1/0/0/5'], ['u6 a+2 kR a3', '4/0/0/2'], ['u3 a+5 kR', '1/0/0/2'],
  ['u6 a+1 kO a4', '6/0/0/0'], ['u6 a+1 kR a5', '5/0/0/1'], ['u6 a+5 kR a5', '1/0/0/5'], ['u6 a+1 kO a+4 kR', '2/0/0/4'], ['u6 a+2 kR a+3 kR', '1/0/0/5'],
  ['u6 a+2 kR a+1 kO a+2 kR', '2/0/0/4'],
] as const;
const AZALIR = [
  ['u6 a+5 a+-2 kO', '6/0/0/0'], ['u6 a+5 a+-2 kR', '3/0/0/3'], ['u6 a+5 a+-2 kR a+2 kR', '1/0/0/5'], ['u6 a+5 a+-5 a5', '6/0/0/0'], ['u6 a+5 u-2 kR', '0/0/1/3'],
  ['u6 a+5 u-2 u2 kR', '1/0/0/5'], ['u6 a+5 u-6 u6 kR', '1/0/0/5'], ['u6 a+5 u-6 kR u6', '1/0/0/5'], ['u2 a+5 u4 kR', '1/0/0/5'], ['u6 a+2 G a+3 kR', '1/0/0/5'],
] as const;
const TEK = [
  ['u6 a+5 kR', '1/0/0/5'], ['u6 a+5 kO', '6/0/0/0'], ['u6 a+2 kR a+3 kR', '1/0/0/5'], ['u6 a+5 a+-2 kR', '3/0/0/3'], ['u6 a+5 G kR', '1/0/0/5'],
  ['u6 a+5 u-6 u6 kR', '1/0/0/5'], ['u6 a+2 u-1 a+3 kR', '1/0/0/4'], ['u6 a+5 a4 g3 kO', '6/0/0/0'],
  ['u6 a+5 u-2 a+-5', '4/0/0/0'],
] as const;
export const sonradanSayilanDenemeleri = (lotlu: boolean): void => {
  altParcaDizileri(lotlu, 'alt iş sonradan sayar', 3, SAYILIR);
  altParcaDizileri(lotlu, 'alt iş sonradan sayar, sayı azalır', 3, AZALIR);
  altParcaDizileri(lotlu, 'alt iş sonradan sayar, üst iş tek operasyonlu', 1, TEK);
};
