import { z } from 'zod';
import { zamanSemasi } from '../zaman.ts';

// 4839, 4726: hatası düzelmiş iki işin yanlış kalmış eski kayıtları. 'fason': siparişe adet yerine stok miktarı yazılmış fason teslimi (kimlik mal
// kabul satırı); 'urun': emir bitmeden çıkıp bütün adediyle yazılmış ürün kalemi (kimlik sevkiyat kalemi).
export const ESKI_KAYIT_TURLERI = ['fason', 'urun'] as const;
export type EskiKayitTuru = (typeof ESKI_KAYIT_TURLERI)[number];
export const ESKI_KAYIT_SINIRI = 100;
const KIMLIK = z.coerce.number<number>().int().positive().max(2147483647);
const MIKTAR = z.string().regex(/^\d{1,14}(\.\d{1,4})?$/);

export const eskiKayitSatiri = z.object({
  tur: z.enum(ESKI_KAYIT_TURLERI),
  kimlik: z.number().int(),
  no: z.string(),
  zaman: zamanSemasi,
  siparisNo: z.string().nullable(),
  firma: z.string().nullable(),
  malzeme: z.string().nullable(),
  birim: z.string().nullable(),
  simdi: MIKTAR,
  // Doğrusu bilinmiyorsa null; o zaman elleNedeni doludur.
  dogru: MIKTAR.nullable(),
  // Fason: siparişin kalemi. Birden çok satır aynı kalemdeyse ekran sonucu birlikte hesaplar.
  siparis: z.object({ satirId: z.number().int(), miktar: MIKTAR, teslim: MIKTAR }).nullable(),
  // Ürün: düzelince sevke dönecek kalan; yoksa null.
  kalan: MIKTAR.nullable(),
  faturali: z.boolean(),
  kapali: z.boolean(),
  // Doluysa satır buradan düzeltilmez.
  elleNedeni: z.string().nullable(),
});
export type EskiKayitSatiri = z.infer<typeof eskiKayitSatiri>;
export const eskiKayitlarCevabi = z.object({ kayitlar: z.array(eskiKayitSatiri), toplam: z.number().int() });
export type EskiKayitlarCevabi = z.infer<typeof eskiKayitlarCevabi>;

// Kişinin ekranda gördüğü miktarlar da gelir; kayıt bu arada değiştiyse hiçbir şey yazılmaz.
export const eskiKayitDuzeltGovdesi = z.object({
  satirlar: z.array(z.object({ tur: z.enum(ESKI_KAYIT_TURLERI), kimlik: KIMLIK, simdi: MIKTAR, dogru: MIKTAR }).strict())
    .min(1, 'Düzeltilecek kaydı seçin.').max(ESKI_KAYIT_SINIRI)
    .refine((l) => new Set(l.map((x) => `${x.tur}:${String(x.kimlik)}`)).size === l.length, 'Aynı kayıt iki kez seçilmiş.'),
}).strict();
export type EskiKayitDuzeltGovdesi = z.input<typeof eskiKayitDuzeltGovdesi>;
export const eskiKayitDuzeltCevabi = z.object({ duzelen: z.number().int() });
// 409 ayrıntısı: değişen satırlar; kayıt artık listede değilse no ve dogru null.
export const eskiKayitDegisenleri = z.object({
  degisen: z.array(z.object({ tur: z.enum(ESKI_KAYIT_TURLERI), kimlik: z.number().int(), no: z.string().nullable(), dogru: MIKTAR.nullable() })),
});
export type EskiKayitDegisenleri = z.infer<typeof eskiKayitDegisenleri>;
