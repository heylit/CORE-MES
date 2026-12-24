import { z } from 'zod';
import { zamanSemasi } from './zaman.ts';

// Listede "Açan / düzenleyen" sütunu: kaydı açan ve son düzenleyen. Bilinmeyen kişi ve zaman null kalır, uydurulmaz.
const izSemasi = z.object({ ad: z.string().nullable(), zaman: zamanSemasi.nullable() });
export const kayitIziSemasi = z.object({
  acan: izSemasi,
  // Açıldıktan sonra değişmemiş kayıtta null.
  duzenleyen: izSemasi.nullable(),
});

export type KayitIzi = z.output<typeof kayitIziSemasi>;
