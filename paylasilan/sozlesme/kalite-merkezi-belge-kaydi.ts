import { z } from 'zod';
import { KM_NITEL_SONUCLAR } from './kalite-merkezi-studyo.ts';

// 4877 D4a: kalite belgesi kayıttan üretilir; çıkarıldığı andaki içeriği ve PDF'i saklanır, sonradan değişen kayıt eski belgeyi değiştirmez.
export const kmBelgeEmriParametresi = z.object({ uretimEmriId: z.coerce.number<number>().int().positive().max(2_147_483_647) });
export const kmCikanBelgeParametresi = z.object({ belgeId: z.coerce.number<number>().int().positive().max(2_147_483_647) });

export const kmRaporSatiri = z.object({
  balonId: z.number().int().positive(),
  no: z.number().int().positive(),
  resim: z.string(),
  revizyon: z.string().nullable(),
  nominal: z.string(),
  alt: z.string().nullable(),
  ust: z.string().nullable(),
  kritik: z.boolean(),
  // Ölçüldükten sonra resimden kaldırılan balon.
  kaldirildi: z.boolean(),
  // Geçerli son ölçüm; hiç ölçülmeyen ya da son ölçümü "yanlış yazım" diye düşürülen balonda boş.
  son: z.object({
    deger: z.string().nullable(), nitel: z.enum(KM_NITEL_SONUCLAR).nullable(), uygun: z.boolean(), kisi: z.string().nullable(), zaman: z.string(), alet: z.string().nullable(),
  }).nullable(),
  // Emirde sayılan bütün ölçümleri: kaç tane ve hangi aralıkta.
  adet: z.number().int().nonnegative(),
  enAz: z.string().nullable(),
  enCok: z.string().nullable(),
  // Son ölçümden önceki, sayılan ve bugünkü sınırın dışında kalan ölçümler; sonuç son ölçümdendir.
  oncekiDisi: z.number().int().nonnegative(),
});
export const kmOlcumRaporu = z.object({
  emirNo: z.string(), emirAdedi: z.number(), parcaNo: z.string(), parcaAd: z.string(),
  satirlar: z.array(kmRaporSatiri),
  olculmemis: z.number().int().nonnegative(),
  sinirDisi: z.number().int().nonnegative(),
  oncekiDisi: z.number().int().nonnegative(),
  yanlisYazim: z.number().int().nonnegative(),
});
export const kmCikanBelge = z.object({ id: z.number().int().positive(), no: z.string(), kisi: z.string().nullable(), zaman: z.string(), neden: z.string().nullable(), bekleyen: z.array(z.string()) });

// Belgeye giren emrin karar bekleyeni ya da açık uygunsuzluğu varken ne olacağı ayardan gelir.
export const KM_BELGE_KIPLERI = ['durdur', 'sor', 'gec'] as const;
export const kmOlcumRaporuCevabi = z.object({
  rapor: kmOlcumRaporu,
  bekleyen: z.array(z.string()),
  kip: z.enum(KM_BELGE_KIPLERI),
  // Ekranda görülen son ölçüm: arada ölçüm gelir ya da düşerse belge çıkarılmaz, rapor yeniden okunur.
  damga: z.string(),
  // Bu emirden ayrılmış ve geri birleşmemiş kollar: ölçümleri kendi raporlarına girer.
  ayriKollar: z.array(z.string()),
  belgeler: z.array(kmCikanBelge),
});
export const kmBelgeCikarGovdesi = z.object({ damga: z.string().min(1).max(100), neden: z.string().trim().min(1).max(500).optional() });
export const kmBelgeCikarCevabi = z.object({ belge: kmCikanBelge });

export type KmRaporSatiri = z.output<typeof kmRaporSatiri>;
export type KmOlcumRaporu = z.output<typeof kmOlcumRaporu>;
export type KmCikanBelge = z.output<typeof kmCikanBelge>;
export type KmBelgeKipi = (typeof KM_BELGE_KIPLERI)[number];
export type KmOlcumRaporuCevabi = z.output<typeof kmOlcumRaporuCevabi>;
export type KmBelgeCikarGovdesi = z.input<typeof kmBelgeCikarGovdesi>;
export type KmBelgeCikarCevabi = z.output<typeof kmBelgeCikarCevabi>;
