import { z } from 'zod';

// 4425 E5: satın alma belgesinin (Teklif Talep Formu, Satınalma Sipariş Emri) sunucuda üretilen PDF'i. İstemci yalnız tür, talep,
// firma ve gördüğü sürümü yollar (Risk k1); içerik kayıttan okunur.
export const SATIN_ALMA_BELGE_TURLERI = ['teklif-talebi', 'siparis-emri'] as const;
export const satinAlmaBelgesiParametresi = z.object({ id: z.guid(), tur: z.enum(SATIN_ALMA_BELGE_TURLERI) });
export const satinAlmaBelgesiSorgusu = z.object({
  firmaId: z.coerce.number<number>().int().positive().max(2147483647),
  // Verilirse talebin sürümü bu olmalı (pencere açıldıktan sonra değişen kayıt eski belgeyle gitmesin); yoksa güncel hâl.
  surum: z.coerce.number<number>().int().nonnegative().max(2147483647).optional(),
});
