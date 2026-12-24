import { hesapIstegi } from './hesap-istekleri.ts';

// Vardiya özeti ve devir (3298): terminalin üst çubuğunda düğmesi yoktur, kabuğun Hesap menüsünden açılır.
export const vardiyaOzetiIstegi = hesapIstegi();
export const vardiyaOzetiAcicisiKaydet = vardiyaOzetiIstegi.kaydet;
export const vardiyaOzetiniAc = vardiyaOzetiIstegi.ac;
export const vardiyaOzetiAcilabilirMi = vardiyaOzetiIstegi.acilabilirMi;
