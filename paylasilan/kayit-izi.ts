import { z } from 'zod';
import { zamanSemasi } from './zaman.ts';

// Listede "Açan / düzenleyen" sütunu: kaydı açan ve son düzenleyen. Bilinmeyen kişi ve zaman null kalır, uydurulmaz.
const izSemasi = z.object({ ad: z.string().nullable(), zaman: zamanSemasi.nullable() });
export const kayitIziSemasi = z.object({
  acan: izSemasi,
  // Açıldıktan sonra değişmemiş kayıtta null.
  duzenleyen: izSemasi.nullable(),
});

// Listede "Onaylayan" sütunu: kaydın yürürlükteki onayları, yeniden eskiye. Hücre ilkini yazar, balon hepsini. Geri alınan, reddedilen ve
// kişisi bilinmeyen onay girmez. `ne` onayın neyin onayı olduğudur (iskonto, termin, basamak); tutar ya da not taşımaz.
export const kayitOnayiSemasi = z.object({
  ad: z.string(),
  zaman: zamanSemasi.nullable(),
  // Vekaleten verildiyse adına onaylanan kişi.
  vekaleten: z.string().nullable(),
  ne: z.string().nullable(),
});
export const kayitOnaylariSemasi = z.array(kayitOnayiSemasi);
export type KayitOnayi = z.output<typeof kayitOnayiSemasi>;

export type KayitIzi = z.output<typeof kayitIziSemasi>;
