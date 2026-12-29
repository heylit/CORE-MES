import { z } from 'zod';
import { KM_NITEL_SONUCLAR, KM_OLCUM_KAYNAKLARI } from './kalite-merkezi-studyo.ts';

// 4877 D3b: sınır dışı ölçüme tek cevap. "yanlis-yazim" ölçümü silmez, hesaplardan düşürür; ölçü yeniden ölçülecek olur.
export const KM_OLCUM_CEVAPLARI = ['yanlis-yazim', 'dogru'] as const;
export type KmOlcumCevabi = (typeof KM_OLCUM_CEVAPLARI)[number];

export const kmOlcumCevabiParametresi = z.object({ olcumId: z.coerce.number<number>().int().positive().max(Number.MAX_SAFE_INTEGER) });
export const kmOlcumCevabiGovdesi = z.object({ cevap: z.enum(KM_OLCUM_CEVAPLARI) });

export const kmCevapBekleyen = z.object({
  olcumId: z.number().int().positive(),
  uretimEmriId: z.number().int().positive(),
  emirNo: z.string(),
  // Numunesiz ölçümde op bilinmez.
  opNo: z.number().int().nullable(),
  parcaNo: z.string(),
  balonNo: z.number().int().positive(),
  nominal: z.string(),
  alt: z.string().nullable(),
  ust: z.string().nullable(),
  deger: z.string().nullable(),
  nitel: z.enum(KM_NITEL_SONUCLAR).nullable(),
  kaynak: z.enum(KM_OLCUM_KAYNAKLARI),
  kisi: z.string().nullable(),
  zaman: z.string(),
  // Aynı kişinin aynı emirde bu ölçüye daha önce kaç kez "yanlış yazdım" dediği.
  yanlisSayisi: z.number().int().nonnegative(),
  // Kapanmış emirde ölçüm düşürülemez; kalite yalnız doğru olduğunu yazıp işi kapatır.
  emirKapandi: z.boolean(),
  cevaplayabilir: z.boolean(),
});
export const kmCevapBekleyenlerCevabi = z.object({ olcumler: z.array(kmCevapBekleyen) });

export type KmOlcumCevabiGovdesi = z.input<typeof kmOlcumCevabiGovdesi>;
export type KmCevapBekleyen = z.output<typeof kmCevapBekleyen>;
export type KmCevapBekleyenlerCevabi = z.output<typeof kmCevapBekleyenlerCevabi>;
