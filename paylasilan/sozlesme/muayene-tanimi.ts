import { z } from 'zod';
import { MUAYENE_BELGE_EN_COK, MUAYENE_HABER_EN_COK_GUN, MUAYENE_YAPANLAR, MUAYENE_YERLERI, type MuayeneTanimi } from '../kaynakta-muayene.ts';

// 5526: adımdaki kaynağında muayene tanımının gövdesi; rota, reçete ve rota, üretim emri sözleşmeleri aynı şemayı okur.
export const muayeneTanimiSemasi = z.object({
  yer: z.enum(MUAYENE_YERLERI).nullable(),
  yapan: z.enum(MUAYENE_YAPANLAR).nullable(),
  haberGun: z.number().int().min(0).max(MUAYENE_HABER_EN_COK_GUN).nullable(),
  belgeler: z.array(z.string().trim().min(1).max(60)).max(MUAYENE_BELGE_EN_COK).transform((l) => [...new Set(l)]),
}) satisfies z.ZodType<MuayeneTanimi>;
