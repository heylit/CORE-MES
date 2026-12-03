import { z } from 'zod';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';
import { logoKartBolumuCevabi } from './logo.ts';

// 4172 (EK 1) dilim 2 ve 7 sözleşmeleri; logo.ts ortak dosyasına dokunmamak için ayrı dosyada.

const kod = z.string();
const ad = z.string().nullable();
const miktar = z.string().regex(/^-?\d+(\.\d+)?$/);

// 4172-7: malzeme kartının "Logo'da" bölümünde anlık birim ve stok okuması.
export const logoAnlikDurumuCevabi = z.object({ acik: z.boolean() });
export type LogoAnlikDurumuCevabi = z.output<typeof logoAnlikDurumuCevabi>;

export const logoKartAnlikCevabi = z.object({
  durum: z.enum(['tamam', 'kapali', 'ortam-degiskeni-yok', 'hata', 'kart-yok']),
  ileti: z.string().nullable(),
  // Logo'daki birim seti satırları, satır sırasıyla. carpan1 birim = carpan2 ana birim (Logo CONVFACT1/CONVFACT2).
  birimler: z.array(z.object({ kod, ad, ana: z.boolean(), carpan1: miktar, carpan2: miktar })),
  // Aynadaki stok tablosuyla aynı biçim; sonOkuma okuma anıdır.
  stok: logoKartBolumuCevabi.shape.stok,
});
export type LogoKartAnlikCevabi = z.output<typeof logoKartAnlikCevabi>;

// 4172-2: Logo seçim listeleri (formlar için) ve günlük kurlar.
const secenek = z.object({ kod, ad });
export const logoSecimListeleriCevabi = z.object({
  odemePlanlari: z.array(secenek),
  masrafMerkezleri: z.array(secenek),
  projeler: z.array(secenek),
  dovizler: z.array(z.object({ tur: z.number().int(), kod, ad })),
  // Her döviz için istenen güne kadarki son kur; dört sütun Logo'daki sırayla (RATES1..4), anlamı ölçülene kadar verilmez.
  kurlar: z.array(z.object({ dovizTuru: z.number().int(), kod: kod.nullable(), tarih: tarihSemasi, kurlar: z.array(miktar.nullable()).length(4) })),
  okumalar: z.array(z.object({ liste: z.enum(['odeme-plani', 'masraf-merkezi', 'doviz', 'kur', 'proje']), sonOkuma: zamanSemasi, sayi: z.number().int() })),
});
export type LogoSecimListeleriCevabi = z.output<typeof logoSecimListeleriCevabi>;
export const logoSecimListeleriSorgusu = z.object({ tarih: tarihSemasi.optional() });
