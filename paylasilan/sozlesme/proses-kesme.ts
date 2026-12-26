import { z } from 'zod';
import { kayitIziSemasi } from '../kayit-izi.ts';
import { surumSemasi } from '../surum.ts';
import { zamanSemasi } from '../zaman.ts';
import {
  KESME_CAP_EN_COK, KESME_ILERLEME_EN_COK, KESME_ISLEMELERI, KESME_KAYNAK_EN_AZ, KESME_KAYNAK_EN_COK, KESME_MALZEME_GRUPLARI, KESME_TAKIM_SINIFLARI,
  KESME_VC_EN_COK, TAKIM_MALZEMELERI,
} from './proses-kural-sabitleri.ts';

// Kesme değerleri (4409, CAPP K5): atölyenin kaynağını yazarak girdiği kesme hızı ve ilerleme. Hazır değer yüklenmez.

// Fazla hane sessizce yuvarlanmaz, reddedilir: sütun o kadar hane tutar.
const olcu = (enCok: number, hane: number, ad: string) => z.number()
  .positive(`${ad} sıfırdan büyük olmalı.`).max(enCok, `${ad} en çok ${String(enCok)} olabilir.`)
  .refine((x) => Math.abs(x * 10 ** hane - Math.round(x * 10 ** hane)) < 1e-6, `${ad} virgülden sonra en çok ${String(hane)} hane olabilir.`);

export const kesmeDegeriGirdisi = z.object({
  malzemeGrubu: z.enum(KESME_MALZEME_GRUPLARI),
  takimSinifi: z.enum(KESME_TAKIM_SINIFLARI),
  capAlt: olcu(KESME_CAP_EN_COK, 3, 'Çap').nullable(),
  capUst: olcu(KESME_CAP_EN_COK, 3, 'Çap').nullable(),
  takimMalzemesi: z.enum(TAKIM_MALZEMELERI),
  isleme: z.enum(KESME_ISLEMELERI),
  // m/dk.
  vc: olcu(KESME_VC_EN_COK, 1, 'Kesme hızı'),
  // Frezede mm/diş, ötekinde mm/dev.
  ilerleme: olcu(KESME_ILERLEME_EN_COK, 4, 'İlerleme'),
  kaynak: z.string().trim().min(KESME_KAYNAK_EN_AZ, 'Değerin kaynağını yazın.').max(KESME_KAYNAK_EN_COK),
});
export const kesmeDegeriEkleGovdesi = kesmeDegeriGirdisi;
export const kesmeDegeriKaydetGovdesi = kesmeDegeriGirdisi.extend({ surum: surumSemasi, aktif: z.boolean() });
export const kesmeDegeriParametresi = z.object({ id: z.coerce.number<number>().int().positive().max(2147483647) });
export const kesmeDegeriYazmaCevabi = z.object({ id: z.number().int(), surum: z.number().int() });

export const kesmeDegeri = z.object({
  id: z.number().int(),
  malzemeGrubu: z.enum(KESME_MALZEME_GRUPLARI),
  takimSinifi: z.enum(KESME_TAKIM_SINIFLARI),
  capAlt: z.number().nullable(),
  capUst: z.number().nullable(),
  takimMalzemesi: z.enum(TAKIM_MALZEMELERI),
  isleme: z.enum(KESME_ISLEMELERI),
  vc: z.number(),
  ilerleme: z.number(),
  kaynak: z.string(),
  aktif: z.boolean(),
  surum: z.number().int(),
  guncelleme: zamanSemasi,
  guncelleyen: z.string().nullable(),
  iz: kayitIziSemasi.optional(),
});
export const kesmeDegerleriCevabi = z.object({ degerler: z.array(kesmeDegeri) });

export type KesmeDegeri = z.output<typeof kesmeDegeri>;
export type KesmeDegerleriCevabi = z.output<typeof kesmeDegerleriCevabi>;
export type KesmeDegeriYazmaCevabi = z.output<typeof kesmeDegeriYazmaCevabi>;
