import { z } from 'zod';
import { listeCevapSemasi, sayfaSorguAlanlari } from '../liste.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';
import { KALITE_MERKEZI_KOLEKSIYONLARI, KM_KIMLIK_BICIMI } from './kalite-merkezi.ts';

// Kalite kayıtlarının değişiklik izi (5364), yeniden eskiye. `kimlik` koleksiyonla birlikte tek kaydın izini verir (Geçmiş penceresi).
export const kmIzlerSorgusu = z.object({
  ...sayfaSorguAlanlari,
  ara: z.string().trim().max(200).optional().transform((a) => (a === '' ? undefined : a)),
  kisi: z.coerce.number<number>().int().positive().max(2147483647).optional(),
  koleksiyon: z.enum(KALITE_MERKEZI_KOLEKSIYONLARI).optional(),
  kimlik: z.string().regex(KM_KIMLIK_BICIMI, 'Kimlik biçimi geçersiz.').optional(),
  baslangic: tarihSemasi.optional(),
  bitis: tarihSemasi.optional(),
}).strict().superRefine((s, ctx) => {
  if (s.baslangic !== undefined && s.bitis !== undefined && s.baslangic > s.bitis) {
    ctx.addIssue({ code: 'custom', path: ['bitis'], message: 'Bitiş tarihi başlangıçtan önce olamaz.' });
  }
  if (s.kimlik !== undefined && s.koleksiyon === undefined) ctx.addIssue({ code: 'custom', path: ['koleksiyon'], message: 'Kaydın türü de verilmeli.' });
});
const izSatiri = z.object({
  id: z.string(), zaman: zamanSemasi, kisi: z.string(), rol: z.string(), islem: z.string(), koleksiyon: z.string(), kimlik: z.string(), no: z.string(),
  // Kayıt silinmişse false: numara bağlantı olmaz.
  kayitVar: z.boolean(),
  degisen: z.array(z.object({ alan: z.string(), eski: z.string(), yeni: z.string() })), gerekce: z.string(),
});
export const kmIzlerCevabi = listeCevapSemasi(izSatiri);
export const kmIzSuzgecleriCevabi = z.object({ kisiler: z.array(z.object({ id: z.number().int(), ad: z.string() })), koleksiyonlar: z.array(z.string()) });

export type KmIzlerSorgusu = z.input<typeof kmIzlerSorgusu>;
export type KmIzSatiri = z.output<typeof izSatiri>;
export type KmIzlerCevabi = z.output<typeof kmIzlerCevabi>;
export type KmIzSuzgecleriCevabi = z.output<typeof kmIzSuzgecleriCevabi>;
