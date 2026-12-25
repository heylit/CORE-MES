import { z } from 'zod';

// 5099 D3: iş emri SmartES'te var olan kayda eşlenir, bağı koparılır. Adaylar SmartES'ten o anda okunur; eşleme SmartES'e hiçbir şey yazmaz.
export const SMARTES_ADAY_AZAMI = 100;
const kimlik = z.coerce.number().int().positive().max(2_147_483_647);
export const smartesAdayParametresi = z.object({ isEmriId: kimlik });
export const smartesAdaySorgusu = z.object({ ara: z.string().trim().max(100).optional() }).strict();
const aday = z.object({
  smartesId: z.number().int(),
  no: z.string(),
  stok: z.string().nullable(),
  operasyon: z.string().nullable(),
  istasyon: z.string().nullable(),
  adet: z.number().nullable(),
  // SmartES'te şimdiye dek üretilen; eşlenince kendiliğinden yazılmaz.
  uretilen: z.number().nullable(),
  tarih: z.string().nullable(),
  // Eşlenemiyorsa nedeni.
  engel: z.string().nullable(),
  uyarilar: z.array(z.string()),
});
export type SmartesAdayi = z.output<typeof aday>;
export const smartesAdaylariCevabi = z.object({
  isEmriId: z.number().int(),
  emirNo: z.string(),
  opNo: z.number().int(),
  ad: z.string(),
  stokNo: z.string(),
  adet: z.number(),
  // Aranan metin; istek boşsa adımın SmartES stok kodu.
  ara: z.string(),
  // Listelenen adaydan fazlası varsa true.
  fazlasiVar: z.boolean(),
  adaylar: z.array(aday),
});
export type SmartesAdaylariCevabi = z.output<typeof smartesAdaylariCevabi>;

// no: kişinin gördüğü SmartES numarası; kayıt arada değiştiyse eşlenmez.
export const smartesEsleGovdesi = z.object({ isEmriId: z.number().int().positive(), smartesId: z.number().int().positive(), no: z.string().min(1).max(200) }).strict();
export type SmartesEsleGovdesi = z.input<typeof smartesEsleGovdesi>;
// bekleyen: eşlemeden önce üretilmiş, "Al" denince yazılacak adet.
export const smartesEsleCevabi = z.object({ emirNo: z.string(), opNo: z.number().int(), smartesNo: z.string(), bekleyen: z.number() });
export type SmartesEsleCevabi = z.output<typeof smartesEsleCevabi>;

export const smartesBagCevabi = z.object({
  isEmriId: z.number().int(),
  emirNo: z.string(),
  opNo: z.number().int(),
  ad: z.string(),
  smartesNo: z.string(),
  // CORE'un açmadığı, elle eşlenmiş kayıt.
  elle: z.boolean(),
  // Koparılınca yazılmadan kapanacak adet ve hareket.
  bekleyen: z.number(),
  hareket: z.number().int(),
});
export type SmartesBagCevabi = z.output<typeof smartesBagCevabi>;
export const smartesBagKoparGovdesi = z.object({ isEmriId: z.number().int().positive(), no: z.string().min(1).max(200), gerekce: z.string().trim().min(3).max(500) }).strict();
export type SmartesBagKoparGovdesi = z.input<typeof smartesBagKoparGovdesi>;
export const smartesBagKoparCevabi = z.object({ emirNo: z.string(), opNo: z.number().int(), smartesNo: z.string(), kapananSayim: z.number(), kapananHareket: z.number().int() });
export type SmartesBagKoparCevabi = z.output<typeof smartesBagKoparCevabi>;
