import { z } from 'zod';
import { tarihSemasi } from '../zaman.ts';
import { TD_DURUMLARI, TD_KAYNAKLARI } from './kalite-merkezi-tedarikci-degerlendirmesi.ts';

// 4513: tedarikçi değerlendirme uçlarının şemaları. Puan yoksa null; sıfır yazılmaz. Durumu olmayan firma "Değerlendirme yok" (null).
export const tdListeSatiri = z.object({
  id: z.number().int().positive(),
  kod: z.string().nullable(),
  ad: z.string(),
  durum: z.enum(TD_DURUMLARI).nullable(),
  kaynak: z.enum(TD_KAYNAKLARI).nullable(),
  ilkPuan: z.number().nullable(),
  anlikPuan: z.number().nullable(),
  sonrakiDegerlendirme: tarihSemasi.nullable(),
});
export type TdListeSatiri = z.output<typeof tdListeSatiri>;
export const tdListeCevabi = z.object({ firmalar: z.array(tdListeSatiri) });
export type TdListeCevabi = z.output<typeof tdListeCevabi>;
