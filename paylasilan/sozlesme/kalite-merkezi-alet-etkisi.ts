import { z } from 'zod';
import { KM_NITEL_SONUCLAR, KM_OLCUM_KAYNAKLARI } from './kalite-merkezi-studyo.ts';

// 4877 D3a: kalibrasyonu uygunsuz çıkan aletin, önceki uygun kalibrasyonundan sonrakine kadar yaptığı ölçümler. Yalnız listelenir; parça ayrılmaz.
export const kmAletEtkisiParametresi = z.object({ kayitId: z.coerce.number<number>().int().positive().max(2147483647) });

export const kmAletEtkisi = z.object({
  kayitId: z.number().int().positive(),
  aletId: z.number().int().positive(),
  aletNo: z.string(),
  aletTuru: z.string(),
  // Uygunsuz çıktığı gün. `oncekiUygun` boşsa daha önce uygun kaydı yoktur ve aletin bütün eski ölçümleri sayılır; `sonrakiUygun` boşsa alet
  // henüz yeniden uygun çıkmamıştır ve bugüne kadarki ölçümleri sayılır.
  tarih: z.string(),
  oncekiUygun: z.string().nullable(),
  sonrakiUygun: z.string().nullable(),
  // Karar verildiyse yalnız karardan sonra gelenler sayılır.
  olcum: z.number().int().nonnegative(),
  // Uygunsuz güne kadar aleti yazılmamış ölçümler: bu alete ait olduğu bilinmez. `izsiz` alet izi tutulmadan önce yazılanlardır.
  aletsiz: z.number().int().nonnegative(),
  izsiz: z.number().int().nonnegative(),
  sonOlcumId: z.number().int().positive(),
  oncekiKarar: z.object({ gerekce: z.string(), kisi: z.string().nullable(), zaman: z.string() }).nullable(),
});
export const kmAletEtkileriCevabi = z.object({ etkiler: z.array(kmAletEtkisi) });

export const kmAletEtkisiOlcumu = z.object({
  id: z.number().int().positive(),
  aletli: z.boolean(),
  emirNo: z.string(),
  parcaNo: z.string(),
  balonNo: z.number().int().positive(),
  nominal: z.string(),
  deger: z.string().nullable(),
  nitel: z.enum(KM_NITEL_SONUCLAR).nullable(),
  uygun: z.boolean(),
  kaynak: z.enum(KM_OLCUM_KAYNAKLARI),
  kisi: z.string().nullable(),
  zaman: z.string(),
});
// Liste aletli ölçümlerle başlar; sınırı aşarsa `kirpildi`.
export const kmAletEtkisiCevabi = z.object({ etki: kmAletEtkisi, olcumler: z.array(kmAletEtkisiOlcumu), kirpildi: z.boolean() });

// sonOlcumId ve oncekiUygun: ekranda görülen son ölçüm ve aralığın başı. Karar yalnız bunlara kadar geçer; bu aletle sonra gelen ölçüm ve
// aralığın geriye uzaması işi yeniden açar.
export const kmAletEtkisiKapatGovdesi = z.object({
  sonOlcumId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  oncekiUygun: z.iso.date().nullable(),
  gerekce: z.string().trim().min(1, 'Gerekçe yazın.').max(500),
});

export type KmAletEtkisi = z.output<typeof kmAletEtkisi>;
export type KmAletEtkileriCevabi = z.output<typeof kmAletEtkileriCevabi>;
export type KmAletEtkisiOlcumu = z.output<typeof kmAletEtkisiOlcumu>;
export type KmAletEtkisiCevabi = z.output<typeof kmAletEtkisiCevabi>;
export type KmAletEtkisiKapatGovdesi = z.input<typeof kmAletEtkisiKapatGovdesi>;
