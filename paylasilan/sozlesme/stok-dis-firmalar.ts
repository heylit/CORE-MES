import { z } from 'zod';
import { ondalikMetinSemasi } from '../ondalik.ts';
import { tarihSemasi } from '../zaman.ts';
import { firmaTuru } from './musteri-tedarikci.ts';

// 4707: dışarıda işi olan firmalar (Fabrika Haritası, Türkiye görünümü). "firmada" ve "yolda" yalnız stok bakiyesidir ve stok
// birimindedir; "gidecek" önceki adımın hazır, henüz gönderilmemiş adedidir. Fiyat, açık adres, telefon ve vergi no taşımaz.
export const DIS_IS_YERLERI = ['firmada', 'yolda', 'gidecek'] as const;
export const DIS_IS_TURLERI = ['fason', 'sevkiyat'] as const;
export const disFirmaIsi = z.strictObject({
  yer: z.enum(DIS_IS_YERLERI),
  tur: z.enum(DIS_IS_TURLERI),
  malzeme: z.string().nullable(),
  miktar: ondalikMetinSemasi,
  birim: z.string().nullable(),
  // Emri bilinmeyen parça da sayılır: kutunun toplamı stoktaki bakiyeye eşit kalır.
  uretimEmriId: z.number().int().positive().nullable(),
  emirNo: z.string().nullable(),
  // Emrin aynı firmada birden çok açık adımı varsa stok hangisinde olduğunu bilmez; adım yazılmaz.
  opNo: z.number().int().nullable(),
  adim: z.string().nullable(),
  // Fasonda dönüş termini, sevkiyatta işin günü. Fasonun termini ve gecikmesi satin-alma.oku ister; yoksa null.
  tarih: tarihSemasi.nullable(),
  gecikme: z.number().int().positive().nullable(),
});
export type DisFirmaIsi = z.output<typeof disFirmaIsi>;
export const disFirma = z.strictObject({
  firmaId: z.number().int().positive(),
  ad: z.string(),
  tur: firmaTuru,
  fason: z.boolean(),
  il: z.string().nullable(),
  yurtDisi: z.boolean(),
  // Koordinat musteri-tedarikci.oku ister; yoksa null (kutu il merkezinde "yaklaşık" durur).
  enlem: z.number().nullable(),
  boylam: z.number().nullable(),
  isler: z.array(disFirmaIsi).min(1),
});
export type DisFirma = z.output<typeof disFirma>;
export const disFirmalarCevabi = z.strictObject({
  firmalar: z.array(disFirma),
  // Kendi fabrikamızın yeri; Sistem Ayarları'nda da Güzergâh'ta da yoksa null, haritada kutusu çizilmez.
  fabrika: z.strictObject({ enlem: z.number(), boylam: z.number() }).nullable(),
});
export type DisFirmalarCevabi = z.output<typeof disFirmalarCevabi>;
