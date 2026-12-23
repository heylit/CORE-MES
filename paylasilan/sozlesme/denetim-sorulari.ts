import { z } from 'zod';
import { beklenenSurum, surumSemasi } from '../surum.ts';
import { zamanSemasi } from '../zaman.ts';
import { DENETIM_BELGELERI } from './denetim-hazirlik.ts';

// İç denetimin soru listeleri (4881 D2a). Liste taslak olarak yazılır, yayımlanan sürüm değişmez; denetim yayındaki sürümle başlar.

export const AZAMI_SORU = 200;
export const AZAMI_SORU_LISTESI = 200;
export const AZAMI_SORU_METNI = 500;
export const SORU_SURUMU_DURUMLARI = ['taslak', 'yayinda', 'eski'] as const;

export const soruMaddesi = z.object({
  belge: z.enum(DENETIM_BELGELERI),
  madde: z.string().trim().min(1, 'Madde boş olamaz.').max(20, 'Madde en çok 20 karakter olur.'),
});
export const soruSemasi = z.object({
  metin: z.string().trim().min(1, 'Soru boş olamaz.').max(AZAMI_SORU_METNI, `Soru en çok ${String(AZAMI_SORU_METNI)} karakter olur.`),
  maddeler: z.array(soruMaddesi).max(DENETIM_BELGELERI.length)
    .refine((l) => new Set(l.map((m) => m.belge)).size === l.length, 'Bir belge soruda bir kez yazılır.'),
});

const kimlik = z.coerce.number<number>().int().positive();
export const soruListesiParametresi = z.object({ id: kimlik });
const listeAlanlari = {
  ad: z.string().trim().min(1, 'Ad boş olamaz.').max(120, 'Ad en çok 120 karakter olur.'),
  departmanNo: z.number().int().positive().nullable(),
};
export const soruListesiAcGovdesi = z.object(listeAlanlari);
export const soruListesiDuzenleGovdesi = z.object({ ...listeAlanlari, aktif: z.boolean(), ...beklenenSurum });
export const soruTaslagiGovdesi = z.object({ sorular: z.array(soruSemasi).max(AZAMI_SORU, `Listede en çok ${String(AZAMI_SORU)} soru olur.`), ...beklenenSurum });
export const soruListesiYayimlaGovdesi = z.object(beklenenSurum);

const departman = z.object({ no: z.number().int(), ad: z.string() });
const surumOzeti = z.object({ no: z.number().int(), soruSayisi: z.number().int(), yayim: zamanSemasi.nullable() });
export const soruListesiSatiri = z.object({
  id: z.number().int(),
  ad: z.string(),
  departman: departman.nullable(),
  aktif: z.boolean(),
  surum: surumSemasi,
  yayinda: surumOzeti.nullable(),
  taslak: surumOzeti.nullable(),
});
export const soruListeleriCevabi = z.object({ listeler: z.array(soruListesiSatiri), departmanlar: z.array(departman) });
export const soruListesiCevabi = soruListesiSatiri.extend({
  yayindakiSorular: z.array(soruSemasi),
  taslakSorular: z.array(soruSemasi),
});

export type Soru = z.output<typeof soruSemasi>;
export type SoruListesiSatiri = z.output<typeof soruListesiSatiri>;
export type SoruListeleriCevabi = z.output<typeof soruListeleriCevabi>;
export type SoruListesiCevabi = z.output<typeof soruListesiCevabi>;
export type SoruListesiAcGovdesi = z.input<typeof soruListesiAcGovdesi>;
export type SoruListesiDuzenleGovdesi = z.input<typeof soruListesiDuzenleGovdesi>;
export type SoruTaslagiGovdesi = z.input<typeof soruTaslagiGovdesi>;
