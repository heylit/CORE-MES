import { z } from 'zod';
import { KESME_ISLEMELERI, KESME_MALZEME_GRUPLARI, TAKIM_MALZEMELERI } from './proses-kural-sabitleri.ts';
import { SEKIL_DURUMLARI } from './proses-kural.ts';

// Takım önerisi (4409, CAPP K5): 3B modeldeki deliklere matkap, en küçük iç köşeye freze ve atölyenin yazdığı kesme değerleri. Takımhane'yi
// göremeyen roller de okur: takımdan yalnız kod, ad, çap ve raftaki adet ile iki uyarı döner.

export const takimOnerileriSorgusu = z.object({
  malzemeNo: z.coerce.number<number>().int().positive().max(2147483647),
  // Seçilmemişse kesme değeri dönmez; ham malzeme metninden tahmin edilmez.
  malzemeGrubu: z.enum(KESME_MALZEME_GRUPLARI).optional(),
});

const onerilenKesme = z.object({
  takimMalzemesi: z.enum(TAKIM_MALZEMELERI),
  isleme: z.enum(KESME_ISLEMELERI),
  vc: z.number(),
  ilerleme: z.number(),
  kaynak: z.string(),
  // dev/dk ve mm/dk; hesaptır.
  devir: z.number().int(),
  ilerlemeHizi: z.number().int().nullable(),
});

export const takimOnerisi = z.object({
  kod: z.string(),
  ad: z.string(),
  capMm: z.number(),
  // Matkap çapı eksi delik çapı; frezede null.
  farkMm: z.number().nullable(),
  raf: z.number().int(),
  grupYazili: z.boolean(),
  bilenmisOlabilir: z.boolean(),
  kesme: z.array(onerilenKesme),
});

const takimListesi = { takimlar: z.array(takimOnerisi), gosterilmeyen: z.number().int() };
export const takimGereksinimi = z.discriminatedUnion('tur', [
  z.object({
    tur: z.literal('matkap'), capMm: z.number().nullable(), derinlikMm: z.number().nullable(), gecis: z.boolean().nullable(), ldOrani: z.number().nullable(),
    disAdayi: z.string().nullable(), adet: z.number().int(), ...takimListesi,
  }),
  z.object({ tur: z.literal('freze'), radyusMm: z.number(), ...takimListesi }),
]);

export const takimOnerileriCevabi = z.object({
  sekil: z.enum(SEKIL_DURUMLARI).exclude(['kartsiz']),
  gereksinimler: z.array(takimGereksinimi),
  // Sınıfı ya da çapı yazılmamış takım kartı sayısı.
  olcusuzKart: z.number().int(),
});

export type TakimOnerileriCevabi = z.output<typeof takimOnerileriCevabi>;
export type TakimGereksinimi = z.output<typeof takimGereksinimi>;
export type TakimOnerisi = z.output<typeof takimOnerisi>;
export type OnerilenKesme = z.output<typeof onerilenKesme>;
