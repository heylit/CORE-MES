import { z } from 'zod';

// Kontrol lotunun kararı üretim emrinin kalite sayfasından (5682). Karar Üretim Terminali'ndekiyle aynı kayıttır: lot kaydı, adıma yazılan
// sağlam ve stoktaki kırmızı aynı işlemde yazılır ya da hiçbiri yazılmaz.
const kimlik = z.coerce.number<number>().int().positive().max(2147483647);
const adet = z.number().int().nonnegative();
const kusurlu = adet.max(999999).nullable();
const bulunan = z.object({ Kritik: kusurlu, Majör: kusurlu, Minör: kusurlu });
export const kontrolLotuParametresi = z.object({ uretimEmriId: kimlik, isEmriId: kimlik });

export const KONTROL_LOTU_ENGELLERI = ['kapandi', 'iptal', 'partilerde', 'gonderilmedi', 'baslamadi', 'tek-parca', 'bitti'] as const;
export const kontrolLotuKarari = z.object({
  no: z.string(), karar: z.enum(['Kabul', 'Ret']), kisi: z.string().nullable(), bulunan, not: z.string().nullable(),
  // redde: retle stokta kırmızıya geçen; serbest: yeniden sunulan lotun kabulüyle kırmızısı kalkan. uyari: kişinin elle yapacağı kaldıysa.
  redde: z.string().nullable(), serbest: z.string().nullable(), uyari: z.string().nullable(),
});
export const kontrolLotu = z.object({
  parti: z.number().int().nullable(), adet,
  // Adımda daha sağlam ya da hatalı yazılmamış parça: kabul edilince en çok bu kadarı sağlam sayılır. ayrilan: hatalı ayrılmış parça.
  kalan: adet, ayrilan: adet,
  // Karar verilemiyorsa nedeni; karar verilmiş lotta da dolu olabilir.
  engel: z.enum(KONTROL_LOTU_ENGELLERI).nullable(),
  // Reddedilen lotun yeniden karara sunulan adedi. retAdedi: reddedildiği andaki adedi; adet ondan küçük değilse retten sonra parça ayrılmadı.
  sunum: z.object({ onceki: z.string(), adet, retAdedi: adet.nullable() }).nullable(),
  kararlar: z.array(kontrolLotuKarari),
});
export const kontrolLotlariCevabi = z.object({ lotlar: z.array(kontrolLotu) });
export const kontrolLotuKararGovdesi = z.object({
  parti: z.number().int().positive().nullable(), karar: z.enum(['kabul', 'ret']), bulunan,
  not: z.string().trim().max(500).nullable(),
  // Kişinin baktığı lot adedi ve (yeniden sunulan lotta) önceki ret kaydı: arada değiştiyse karar yazılmaz.
  lotAdedi: z.number().int().positive(), onceki: z.string().max(100).nullable(),
  kabulAdedi: adet,
});
export const kontrolLotuKararCevabi = z.object({ karar: kontrolLotuKarari, sayilan: adet });

export type KontrolLotuEngeli = (typeof KONTROL_LOTU_ENGELLERI)[number];
export type KontrolLotuKarari = z.output<typeof kontrolLotuKarari>;
export type KontrolLotu = z.output<typeof kontrolLotu>;
export type KontrolLotuKararGovdesi = z.output<typeof kontrolLotuKararGovdesi>;
export type KontrolLotuKararCevabi = z.output<typeof kontrolLotuKararCevabi>;
