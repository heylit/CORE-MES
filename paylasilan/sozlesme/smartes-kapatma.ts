import { z } from 'zod';

// 5099 D4: gönderilmiş iş SmartES'te pasife alınır ya da silinir. İkisi de istektir: SmartES'e birkaç saniye içinde koşan gönderim işi yazar.
export const SMARTES_KAPATMA_ISLEMLERI = ['pasif', 'sil'] as const;
export type SmartesKapatmaIslemi = (typeof SMARTES_KAPATMA_ISLEMLERI)[number];
const kimlik = z.coerce.number().int().positive().max(2_147_483_647);
export const smartesKapatmaParametresi = z.object({ emirId: kimlik });
export const smartesKapatmaOnizlemesi = z.object({
  emirId: z.number().int(),
  emirNo: z.string(),
  // SmartES o anda okunamadıysa nedeni; o zaman adımların engeli de budur.
  okunamadi: z.string().nullable(),
  // SmartES'te işi olan adımlar; bağı koparılmış iş de listededir.
  adimlar: z.array(z.object({
    isEmriId: z.number().int(),
    opNo: z.number().int(),
    ad: z.string(),
    smartesNo: z.string(),
    kopuk: z.boolean(),
    // SmartES'te üretilen, hatalı dahil; okunamadıysa null.
    uretilen: z.number().nullable(),
    // SmartES'te şu an tezgâhta çalışılıyor.
    calisiyor: z.boolean(),
    pasifEngeli: z.string().nullable(),
    silmeEngeli: z.string().nullable(),
  })),
});
export type SmartesKapatmaOnizlemesi = z.output<typeof smartesKapatmaOnizlemesi>;

const adimlar = z.array(z.object({ isEmriId: z.number().int().positive(), no: z.string().min(1).max(200) }).strict()).min(1).max(200)
  .refine((l) => new Set(l.map((a) => a.isEmriId)).size === l.length, 'Aynı adım iki kez yazılmış.');
// no: kişinin gördüğü SmartES numarası; bağ arada değiştiyse istek yazılmaz.
export const smartesPasifGovdesi = z.object({ adimlar }).strict();
export type SmartesPasifGovdesi = z.input<typeof smartesPasifGovdesi>;
export const smartesSilGovdesi = z.object({ adimlar, gerekce: z.string().trim().min(3).max(500) }).strict();
export type SmartesSilGovdesi = z.input<typeof smartesSilGovdesi>;
export const smartesKapatmaCevabi = z.object({ istenen: z.number().int() });
export type SmartesKapatmaCevabi = z.output<typeof smartesKapatmaCevabi>;

// Adımların son pasife alma ya da silme isteği. ileti: olmadıysa nedeni.
export const smartesKapatmaDurumu = z.object({
  adimlar: z.array(z.object({ isEmriId: z.number().int(), opNo: z.number().int(), islem: z.enum(SMARTES_KAPATMA_ISLEMLERI), durum: z.enum(['bekliyor', 'tamam', 'hata', 'dustu']), ileti: z.string().nullable() })),
});
export type SmartesKapatmaDurumu = z.output<typeof smartesKapatmaDurumu>;
