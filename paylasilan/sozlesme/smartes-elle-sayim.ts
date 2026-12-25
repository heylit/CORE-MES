import { z } from 'zod';
import { smartesGonderimParametresi } from './smartes-elle-gonderim.ts';

// 5099 D2: emrin SmartES üretim sayıları. Göster SmartES'ten o anda okur, hiçbir şey yazmaz. Bilinmeyen adet null'dır; sıfır SmartES'in bildirdiği sıfırdır.
export const smartesSayilarParametresi = smartesGonderimParametresi;
const adet = z.number().nullable();
export const smartesSayilarCevabi = z.object({
  emirId: z.number().int(),
  emirNo: z.string(),
  // SmartES okunamadıysa nedeni; adımların smartes alanları null'dır.
  okunamadi: z.string().nullable(),
  // Al bütün emirde kapalıysa nedeni (sayım aktarımı kapalı, emir kapalı, alınacak adım yok).
  alinmaz: z.string().nullable(),
  adimlar: z.array(z.object({
    isEmriId: z.number().int(),
    opNo: z.number().int(),
    ad: z.string(),
    smartesNo: z.string().nullable(),
    smartes: z.object({ saglam: adet, hatali: adet }).nullable(),
    core: z.object({ saglam: z.number(), hatali: z.number() }),
    // SmartES okunup CORE'a henüz yazılmamış adet ve nedenleri.
    bekleyen: z.number(),
    bekleyenNedenleri: z.array(z.string()),
    // SmartES adedi neden yok ya da bu adımın sayısı neden alınmaz.
    neden: z.string().nullable(),
    alinir: z.boolean(),
  })),
});
export type SmartesSayilarCevabi = z.output<typeof smartesSayilarCevabi>;

// Al: SmartES kayıtları tarih sırasıyla, istek başına sınırlı pencere okunur; `devam` doluysa istemci oradan sürdürür.
export const smartesSayilariAlGovdesi = z.object({ emirId: z.number().int().positive(), devam: z.iso.datetime().nullable() }).strict();
export type SmartesSayilariAlGovdesi = z.input<typeof smartesSayilariAlGovdesi>;
export const smartesSayilariAlCevabi = z.object({
  // Bu ana kadar okundu.
  okunan: z.string(),
  devam: z.string().nullable(),
  // Okuma düştüyse nedeni: bu ana kadar okunan yazılmıştır, kalanı okunmamıştır.
  hata: z.string().nullable(),
  // Hatalı adet okuması kendi ayarındadır; kapalıysa false.
  hataliOkundu: z.boolean(),
  yazilan: z.number(),
  onayda: z.number(),
  bekleyen: z.number(),
  yazilamayan: z.number(),
});
export type SmartesSayilariAlCevabi = z.output<typeof smartesSayilariAlCevabi>;
