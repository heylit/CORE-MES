import { z } from 'zod';
import { zamanSemasi } from '../zaman.ts';
import { HATALI_KURUL_BIRIMLERI, KURUL_HALLERI, KURUL_KIPLERI, KURUL_SATIR_HALLERI } from './hatali-kurul-sabitleri.ts';
import { HATALI_KARARLARI } from './uretim-emirleri.ts';

const kimlik = z.number().int().positive();
const kisaMetin = z.string().trim().max(500, 'Gerekçe en çok 500 karakter olur.');
export const kmKurulSatiri = z.object({
  birim: z.enum(HATALI_KURUL_BIRIMLERI), onay: z.boolean(), hal: z.enum(KURUL_SATIR_HALLERI),
  imza: z.object({ kisi: z.string(), zaman: zamanSemasi, aciklama: z.string().nullable(), yerine: z.boolean() }).nullable(),
});
export type KmKurulSatiri = z.output<typeof kmKurulSatiri>;
// Kalite Merkezi'ni görmeyen imzacı da okur: benzer hata, operatör adı, maliyet ve başka kayda geçiş yoktur.
export const kmHataliKurulu = z.object({
  // ncrKimlik: kararın uygunsuzluk kaydı; yalnız Kalite Merkezi'ni görene yazılır.
  id: kimlik, hataliId: kimlik, ncrKimlik: z.string().optional(), hal: z.enum(KURUL_HALLERI), kip: z.enum(KURUL_KIPLERI),
  emirNo: z.string(), opNo: z.number().int(), opAd: z.string(), parcaNo: z.string(), parcaAd: z.string(), adet: z.number().int(), neden: z.string(), lot: z.string().nullable(),
  inceleme: z.string().nullable(), dosyalar: z.array(z.object({ kimlik: z.string(), ad: z.string(), resim: z.boolean(), sonradan: z.boolean() })),
  karar: z.enum(HATALI_KARARLARI), ciddiyet: z.enum(['Majör', 'Kritik']), gerekce: z.string().nullable(), yazan: z.string(), zaman: zamanSemasi,
  satirlar: z.array(kmKurulSatiri), hakkim: z.object({ birim: z.enum(HATALI_KURUL_BIRIMLERI), yerine: z.boolean() }).nullable(), geriCekebilir: z.boolean(),
  kapanis: z.object({ kisi: z.string(), zaman: zamanSemasi, gerekce: z.string().nullable() }).nullable(),
  // Geç'te reddedilen karar uygulanmıştır: onaylayan birim gerekçeyle kabul edene ya da bağlı DÖF kapanana dek uygunsuzluk kaydı kapanmaz.
  redKabulu: z.object({ kisi: z.string(), zaman: zamanSemasi, gerekce: z.string() }).nullable(), redBekliyor: z.boolean(), redKabulEdebilir: z.boolean(),
});
export type KmHataliKurulu = z.output<typeof kmHataliKurulu>;
export const kmKurullarSorgusu = z.object({ hataliId: z.coerce.number<number>().int().positive().max(2147483647).optional() }).strict();
export const kmKurullarCevabi = z.object({ kurullar: z.array(kmHataliKurulu) });
export type KmKurullarCevabi = z.output<typeof kmKurullarCevabi>;
export const kmKurulParametresi = z.object({ kurulId: z.coerce.number<number>().int().positive().max(2147483647) });
export const kmKurulDosyasiParametresi = kmKurulParametresi.extend({ kimlik: z.string().min(1).max(200) });
export const kmKurulImzaGovdesi = z.object({
  birim: z.enum(HATALI_KURUL_BIRIMLERI), karar: z.enum(['onay', 'ret']), aciklama: kisaMetin.nullish().transform((d) => (d ? d : null)),
}).strict();
export type KmKurulImzaYazisi = z.output<typeof kmKurulImzaGovdesi>;
export const kmKurulImzaCevabi = z.object({
  hal: z.enum(KURUL_HALLERI), uyari: z.string().nullable(),
  // Son imza eksik adet bıraktıysa ve imzalayan emir açabiliyorsa telafinin açılacağı emir.
  telafiEmriId: kimlik.nullable(),
});
export type KmKurulImzaCevabi = z.output<typeof kmKurulImzaCevabi>;
export const kmKurulGerekceGovdesi = z.object({ gerekce: kisaMetin.min(1, 'Gerekçe yazın.') }).strict();
export const kmKurulTamamCevabi = z.object({ tamam: z.literal(true) });
