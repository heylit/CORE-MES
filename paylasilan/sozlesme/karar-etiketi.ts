import { z } from 'zod';
import { KARAR_ETIKETI_TURLERI } from '../etiket-sabitleri.ts';

export const kararEtiketi = z.object({ tur: z.enum(KARAR_ETIKETI_TURLERI), id: z.number().int().positive(), ad: z.string() });
