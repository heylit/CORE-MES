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
  parti: z.number().int().nullable(), lot: z.object({ sira: z.number().int(), toplam: z.number().int() }).nullable(), adet,
  // Adımda daha sağlam ya da hatalı yazılmamış parça: kabul edilince en çok bu kadarı sağlam sayılır. ayrilan: hatalı ayrılmış parça.
  // gelmeyen: istasyona daha gelmemiş parça; sıfır değilse karar yazılmaz.
  kalan: adet, ayrilan: adet, gelmeyen: adet,
  // Karar verilemiyorsa nedeni; karar verilmiş lotta da dolu olabilir.
  engel: z.enum(KONTROL_LOTU_ENGELLERI).nullable(),
  // Reddedilen lotun yeniden karara sunulan adedi. retAdedi: reddedildiği andaki adedi; adet ondan küçük değilse retten sonra parça ayrılmadı.
  sunum: z.object({ onceki: z.string(), adet, retAdedi: adet.nullable() }).nullable(),
  kararlar: z.array(kontrolLotuKarari),
});
// Operasyonun lotlara bölünmesini ve lotların birleştirilmesini engelleyen neden.
export const LOT_BOLME_ENGELLERI = ['kapandi', 'iptal', 'partilerde', 'planda-bolunmus', 'kayit-var', 'bitti'] as const;
export const kontrolLotlariCevabi = z.object({
  lotlar: z.array(kontrolLotu),
  // eksik: karara bağlanmış lotların, operasyonun bugünkü adedini aşan kısmı. Kalite istasyonunda olmayan operasyonda boş.
  bolme: z.object({ adet, bolunmus: z.boolean(), eksik: adet, engel: z.enum(LOT_BOLME_ENGELLERI).nullable() }).nullable(),
});
// adet: kişinin böldüğü operasyon adedi; arada değiştiyse bölünmez.
export const kontrolLotuBolmeGovdesi = z.object({ adet, adetler: z.array(z.number().int().positive()).min(1).max(1000) });
export const kontrolLotuBolmeCevabi = z.object({ lotSayisi: adet });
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
export type LotBolmeEngeli = (typeof LOT_BOLME_ENGELLERI)[number];
export type KontrolLotlariCevabi = z.output<typeof kontrolLotlariCevabi>;
export type KontrolLotuBolmeGovdesi = z.output<typeof kontrolLotuBolmeGovdesi>;
export type KontrolLotuKararCevabi = z.output<typeof kontrolLotuKararCevabi>;
