import type { KayitTuru } from '../kayit-aramasi.ts';

// 4179 a: belge türü ve ayrıntı alanlarının sabitleri; istemci değer olarak okur (zod taşımaz).
export const BILGI_ALANI_TURLERI = ['metin', 'kayit', 'liste'] as const;
export type BilgiAlaniTuru = (typeof BILGI_ALANI_TURLERI)[number];
// Kayıttan seçilen alanın bağlanabildiği genel arama türleri; seçim kişinin kendi aramasıyla, kendi yetkisiyle yapılır.
export const BAGLANABILIR_KAYITLAR = ['malzeme', 'emir', 'siparis', 'alim', 'talep', 'firma', 'cizim'] as const satisfies readonly KayitTuru[];
export type BaglanabilirKayit = (typeof BAGLANABILIR_KAYITLAR)[number];
export const BILGI_AD_SINIRI = 60;
export const BILGI_METIN_SINIRI = 200;
export const TUR_ALAN_SINIRI = 20;
