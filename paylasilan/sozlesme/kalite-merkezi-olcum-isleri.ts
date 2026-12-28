import { z } from 'zod';
import { KM_NITEL_SONUCLAR, KM_OLCUM_KAYNAKLARI } from './kalite-merkezi-studyo.ts';

// 4877 D1: bekleyen ölçümler Kalite işleri listesindedir; iş açılınca ölçüler ve son ölçülen değerler gelir.
const kimlik = z.coerce.number<number>().int().positive().max(2147483647);
export const kmOlcumIsiParametresi = z.object({ numuneId: kimlik });
export const kmIlkParcaOlculeriParametresi = z.object({ uretimEmriId: kimlik });
export const kmIlkParcaOlculeriSorgusu = z.object({ isEmriId: kimlik });

export const kmOlcumIsi = z.object({
  numuneId: z.number().int().positive(),
  uretimEmriId: z.number().int().positive(),
  emirNo: z.string(),
  opNo: z.number().int(),
  malzemeNo: z.number().int().positive().nullable(),
  parcaNo: z.string(),
  parcaAd: z.string(),
  // İlk parça numunesinin kararı ilk parça onayıdır; numuneye ayrıca karar verilmez.
  ilkParca: z.boolean(),
  neden: z.string(),
  parcaSayisi: z.number().int().nonnegative().nullable(),
  kritik: z.boolean(),
  isteyen: z.string().nullable(),
  istendi: z.string(),
  emirBitti: z.boolean(),
  beklenen: z.number().int().nonnegative(),
  girilen: z.number().int().nonnegative(),
  sinirDisi: z.number().int().nonnegative(),
});
export const kmOlcumIsleriCevabi = z.object({ isler: z.array(kmOlcumIsi) });

export const kmIsOlcusu = z.object({
  balonId: z.number().int(),
  no: z.number().int().positive(),
  nominal: z.string(),
  alt: z.string().nullable(),
  ust: z.string().nullable(),
  kritik: z.boolean(),
  son: z.object({
    deger: z.string().nullable(), nitel: z.enum(KM_NITEL_SONUCLAR).nullable(), uygun: z.boolean(), kisi: z.string().nullable(), zaman: z.string(),
    kaynak: z.enum(KM_OLCUM_KAYNAKLARI),
    // Sınır dışı değer cevaplanana dek "bekliyor"; yetkili kişi panelden cevaplar.
    olcumId: z.number().int().positive(), cevap: z.enum(['bekliyor', 'dogru']).nullable(), cevaplayabilir: z.boolean(),
  }).nullable(),
  // "Yanlış yazdım" denip düşürülen değerler; kararı veren kişi görür.
  yanlislar: z.array(z.object({ deger: z.string().nullable(), nitel: z.enum(KM_NITEL_SONUCLAR).nullable(), kisi: z.string().nullable(), zaman: z.string() })),
});
// sonOlcumId: ekrandaki değerlerin en yenisi. Kararla geri gönderilir; arada yeni ölçü girildiyse karar yazılmaz.
export const kmOlcumIsiCevabi = z.object({ is: kmOlcumIsi, olculer: z.array(kmIsOlcusu), sonOlcumId: z.number().int().nullable() });
// numuneId: ölçünün gireceği açık ilk parça numunesi; istenmemişse boş.
export const kmIlkParcaOlculeriCevabi = z.object({
  malzemeNo: z.number().int().positive().nullable(), opNo: z.number().int().nullable(), numuneId: z.number().int().positive().nullable(),
  olculer: z.array(kmIsOlcusu), sonOlcumId: z.number().int().nullable(),
  // Sınır dışı ölçüm aralığında sayılmış bekleyen: onay onu sağlama geçirmez, ayrı karara ayırır.
  onaydaAyrilacak: z.number().int().nonnegative().optional(),
});

export type KmOlcumIsi = z.output<typeof kmOlcumIsi>;
export type KmOlcumIsleriCevabi = z.output<typeof kmOlcumIsleriCevabi>;
export type KmIsOlcusu = z.output<typeof kmIsOlcusu>;
export type KmOlcumIsiCevabi = z.output<typeof kmOlcumIsiCevabi>;
export type KmIlkParcaOlculeriCevabi = z.output<typeof kmIlkParcaOlculeriCevabi>;
