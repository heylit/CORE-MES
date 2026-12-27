import { z } from 'zod';
import { zamanSemasi } from '../zaman.ts';
import { TAKIP_ADIM_DURUMLARI } from './is-takibi.ts';

// 5338: Üretim > Canlı'da kart açılınca okunanlar. Makinenin hâli burada yoktur: ayrıntı da duvarın hâlini gösterir. Kişi adı ve kişiye ait süre
// taşımaz.
const kimlik = z.number().int().positive();
const adet = z.number().int().nonnegative();
export const panoMakineParametresi = z.object({ id: z.coerce.number<number>().int().positive() });
export const panoIsiParametresi = z.object({ isEmriId: z.coerce.number<number>().int().positive() });

// Üst üste binince önce gelen görünür.
export const CIZELGE_HALLERI = ['calisti', 'planli-durus', 'durdu', 'durakli', 'ariza', 'bakim'] as const;
export type CizelgeHali = (typeof CIZELGE_HALLERI)[number];
export const makineCizelgesi = z.object({
  an: zamanSemasi,
  // Eksen, tam saatlerde.
  bas: zamanSemasi, bit: zamanSemasi,
  // Şimdiye kadar olan; birbirine binmez, eksene kırpılmıştır.
  seritler: z.array(z.object({ hal: z.enum(CIZELGE_HALLERI), bas: zamanSemasi, bit: zamanSemasi })),
  // Gerçek saatleriyle: dün başlayan duruş dünün saatini taşır. bit null: sürüyor. planliDk: içinde geçen planlı duruş; bilinmiyorsa null.
  duruslar: z.array(z.object({ hal: z.enum(CIZELGE_HALLERI).exclude(['calisti']), bas: zamanSemasi, bit: zamanSemasi.nullable(), neden: z.string().nullable(), planliDk: adet.nullable() })),
  // Canlı plandaki işler, eksene düşenler; bölünmüş işte makinenin kendi payı.
  planlar: z.array(z.object({ isEmriId: kimlik, bas: zamanSemasi, bit: zamanSemasi })),
});
export type MakineCizelgesi = z.output<typeof makineCizelgesi>;

export const isAdimlari = z.object({
  an: zamanSemasi,
  // adet: açık iç adımın hedefi, fason adımda gönderilen; biten iç adımda null. biten: fasonda dönen.
  adimlar: z.array(z.object({ isEmriId: kimlik, opNo: z.number().int(), ad: z.string(), yer: z.string().nullable(), fason: z.boolean(), durum: z.enum(TAKIP_ADIM_DURUMLARI), biten: adet, adet: adet.nullable() })),
});
export type IsAdimlari = z.output<typeof isAdimlari>;
