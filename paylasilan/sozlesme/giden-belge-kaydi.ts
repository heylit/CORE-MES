import { z } from 'zod';

// 4947: gitmeyen belgenin CORE'daki kaydı. Bulunamayan ya da numarası okunamayan belgede null. Firma ve yol yalnız o belgeyi okuyabilene gelir; ötekinde null.
export const gidenBelgeKaydi = z.object({ no: z.string(), tarih: z.string().nullable(), firma: z.string().nullable(), yol: z.string().nullable() }).strict();
export type GidenBelgeKaydi = z.output<typeof gidenBelgeKaydi>;
