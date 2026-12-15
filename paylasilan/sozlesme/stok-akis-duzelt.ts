import { z } from 'zod';
import { URETIM_AKISI_STOK_DUZELTME_TURLERI, URETIM_AKISI_STOK_EYLEMLERI } from './uretim-akisi-sabitleri.ts';

// 4500: üretim akışından stok hareketi ve yoldaki teslim düzeltmesi. Sunucu eski hareketi ters çevirir ve doğrusunu aynı işlemde
// yazar; kayıt silinmez. konumId: nereye/nereden düzeltmesinde doğru yer; miktar: miktar düzeltmesinde doğru miktar.
const KIMLIK = z.coerce.number<number>().int().positive().max(2147483647);
const miktar = z.string().trim().regex(/^\d{1,12}(\.\d{1,3})?$/, 'Miktarı sayı olarak yazın (en çok 3 ondalık).');

export const akisDuzeltGovdesi = z.object({
  eylem: z.enum(URETIM_AKISI_STOK_EYLEMLERI),
  konumId: KIMLIK.optional(),
  miktar: miktar.optional(),
  neden: z.string().trim().min(1, 'Düzeltme nedenini yazın.').max(200),
  eksiOnay: z.boolean().optional(),
}).strict();
export type AkisDuzeltGovdesi = z.input<typeof akisDuzeltGovdesi>;

// Düzeltme penceresinin yer listesi: düzeltilen kaydın türü, kimliği ve eylemi (nereye ya da nereden).
export const akisDuzeltYerleriSorgusu = z.object({
  tur: z.enum(URETIM_AKISI_STOK_DUZELTME_TURLERI),
  id: KIMLIK,
  eylem: z.enum(['nereye', 'nereden']),
});
export const akisDuzeltYerleriCevabi = z.object({
  yerler: z.array(z.object({ konumId: z.number().int(), ad: z.string(), tur: z.string(), serbest: z.string().nullable(), pasif: z.string().nullable() })),
});
export type AkisDuzeltYerleriCevabi = z.infer<typeof akisDuzeltYerleriCevabi>;
