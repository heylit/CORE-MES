import { z } from 'zod';
import { MUAYENE_YAPANLAR, MUAYENE_YERLERI } from '../kaynakta-muayene.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';
import { bagliDosyaSemasi, dosyaOzeti } from './dosya.ts';

// 5526: kaynağında muayenenin randevusu, kararı ve belgeleri. Tanımı emre kopyalanmış adımlar buradadır; tanımsız eski adım 3809'daki uçta kalır.
const KIMLIK = z.number().int().positive().max(2147483647);
const yolKimligi = z.coerce.number<number>().pipe(KIMLIK);
const adet = z.number().int('Adet tam sayı olmalı.').min(0, 'Adet eksi olamaz.').max(1_000_000);
const bosNull = (azami: number, ileti: string) => z.string().trim().max(azami, ileti).nullish().transform((d) => (d ? d : null));

export const muayeneAdimParametresi = z.object({ isEmriId: yolKimligi });
export const muayeneKararParametresi = z.object({ isEmriId: yolKimligi, kararNo: yolKimligi });
export const muayeneKararBelgesiParametresi = muayeneKararParametresi.extend({ ozet: dosyaOzeti });

export const muayeneRandevusuSemasi = z.object({
  sira: KIMLIK, hal: z.enum(['acik', 'iptal', 'kapandi']), cagri: z.string().nullable(), an: z.string().nullable(), gelecek: z.string().nullable(),
  aciklama: z.string().nullable(), yazan: z.string().nullable(), zaman: z.string(),
});
export type MuayeneRandevusu = z.output<typeof muayeneRandevusuSemasi>;

export const muayeneSatiriSemasi = z.object({
  isEmriId: KIMLIK, uretimEmriId: KIMLIK, emirNo: z.string(), opNo: z.number().int(), parcaNo: z.string(), parcaAd: z.string(),
  yer: z.enum(MUAYENE_YERLERI), yerAdi: z.string().nullable(), yapan: z.enum(MUAYENE_YAPANLAR), istenen: z.array(z.string()),
  // toplam: adımdan geçecek adet; bekleyen: gelmiş ve karara bağlanmamış adet.
  toplam: z.number().int(), bekleyen: z.number().int(), kabul: z.number().int(), red: z.number().int(), kararSayisi: z.number().int(),
  bitti: z.boolean(), bekletildi: z.boolean(),
  // Canlı plandaki başlangıç günü ve en geç haber günü; planda yeri yoksa boştur.
  planlanan: z.string().nullable(), haberTarihi: z.string().nullable(), randevu: muayeneRandevusuSemasi.nullable(),
});
export type MuayeneSatiri = z.output<typeof muayeneSatiriSemasi>;

export const muayeneKararSatiriSemasi = z.object({
  kararNo: KIMLIK, kabul: z.number().int(), red: z.number().int(), muayeneEden: z.string().nullable(), kurulus: z.string().nullable(),
  muayeneTarihi: z.string().nullable(), aciklama: z.string().nullable(), yazan: z.string().nullable(), zaman: z.string(),
  geriAlma: z.object({ neden: z.string(), yazan: z.string().nullable(), zaman: z.string() }).nullable(),
  belgeler: z.array(bagliDosyaSemasi),
});
export type MuayeneKararSatiri = z.output<typeof muayeneKararSatiriSemasi>;
export const muayeneAyrintisiCevabi = z.object({
  satir: muayeneSatiriSemasi,
  // Yazılacak kararın numarası; belgeler karardan önce bu numaraya yüklenir.
  kararNo: KIMLIK, belgeler: z.array(bagliDosyaSemasi), kararlar: z.array(muayeneKararSatiriSemasi), randevular: z.array(muayeneRandevusuSemasi),
  nedenler: z.array(z.object({ kod: z.string(), ad: z.string() })),
});
export type MuayeneAyrintisi = z.output<typeof muayeneAyrintisiCevabi>;

// Emrin sayfasında, Kalite Merkezi'nin iş emri sayfasında ve sevkte okunan kararlar ile belgeleri; yazılacak kararın taslağı burada yoktur.
export const emrinMuayeneleriParametresi = z.object({ id: yolKimligi });
export const emrinMuayeneBelgesiParametresi = z.object({ id: yolKimligi, isEmriId: yolKimligi, kararNo: yolKimligi, ozet: dosyaOzeti });
export const emrinMuayeneleriCevabi = z.object({ muayeneler: z.array(z.object({ satir: muayeneSatiriSemasi, kararlar: z.array(muayeneKararSatiriSemasi) })) });
export type EmrinMuayeneleriCevabi = z.output<typeof emrinMuayeneleriCevabi>;

export const muayeneKarariGovdesi = z.object({
  // Ekranda görülen bekleyen ve karar numarası: arada başkası karar yazdıysa ya da parça geldiyse karar reddedilir.
  bekleyen: adet, kararNo: KIMLIK, kabul: adet, red: adet,
  muayeneEden: z.string().trim().min(1, 'Muayene eden kişiyi yazın.').max(120), kurulus: bosNull(120, 'Kuruluş en çok 120 karakter olur.'),
  muayeneTarihi: tarihSemasi, hurdaNedeniKodu: z.string().max(40).nullish(), aciklama: bosNull(300, 'Not en çok 300 karakter olur.'),
}).strict().refine((g) => g.kabul + g.red > 0, { message: 'Kabul ya da ret adedini yazın.', path: ['kabul'] });
export type MuayeneKarariGovdesi = z.input<typeof muayeneKarariGovdesi>;
export type MuayeneKarari = z.output<typeof muayeneKarariGovdesi>;
export const muayeneKarariCevabi = z.object({ ayrinti: muayeneAyrintisiCevabi, uyari: z.string().nullable() });
export type MuayeneKarariCevabi = z.output<typeof muayeneKarariCevabi>;

const nedenMetni = z.string().trim().min(1, 'Nedenini yazın.').max(500, 'Neden en çok 500 karakter olur.');
export const muayeneGeriAlGovdesi = z.object({ neden: nedenMetni }).strict();
// sonSira: ekranda görülen son randevu satırı (yoksa 0); arada değiştiyse yazılmaz.
export const muayeneRandevuGovdesi = z.object({
  sonSira: z.number().int().min(0), cagri: tarihSemasi, an: zamanSemasi, gelecek: z.string().trim().min(1, 'Kimin geleceğini yazın.').max(200), aciklama: bosNull(500, 'Not en çok 500 karakter olur.'),
}).strict();
export type MuayeneRandevuGovdesi = z.input<typeof muayeneRandevuGovdesi>;
export const muayeneRandevuIptalGovdesi = z.object({ sonSira: z.number().int().min(1), neden: nedenMetni }).strict();
export const muayeneKararBelgesiGovdesi = z.object({
  ozet: dosyaOzeti, dosyaAdi: z.string().trim().min(1, 'Dosya adı zorunlu.').max(200), belgeTuru: z.string().trim().min(1, 'Belge türü zorunlu.').max(60),
}).strict();
export type MuayeneKararBelgesiGovdesi = z.input<typeof muayeneKararBelgesiGovdesi>;

export const muayeneYapilanSorgusu = z.object({ baslangic: tarihSemasi, bitis: tarihSemasi });
export const muayeneYapilanSatiri = muayeneKararSatiriSemasi.omit({ belgeler: true }).extend({
  isEmriId: KIMLIK, uretimEmriId: KIMLIK, emirNo: z.string(), opNo: z.number().int(), parcaNo: z.string(), parcaAd: z.string(), yer: z.enum(MUAYENE_YERLERI),
});
export type MuayeneYapilanSatiri = z.output<typeof muayeneYapilanSatiri>;
export const muayeneYapilanCevabi = z.object({ satirlar: z.array(muayeneYapilanSatiri) });
