import { z } from 'zod';
import { kararEtiketi } from './karar-etiketi.ts';
import { KM_NITEL_SONUCLAR } from './kalite-merkezi-studyo.ts';

// 4877 D3c: sınır dışı ölçümün "doğru" denmesiyle kalite kararına ayrılan parça. Ayrılamayan parça yeriyle ve nedeniyle görünür.
export const KM_AYIRMA_YERLERI = ['sonraki-adim', 'yolda', 'fasonda', 'numunede', 'sevkte', 'lotta', 'gecmis', 'bulunamadi'] as const;
export const KM_AYRILAMAMA_NEDENLERI = ['makine', 'isEmri', 'emirKapandi', 'parcaYok', 'hata'] as const;
export const KM_AYIRMA_KARARLARI = ['saglam', 'hatali', 'red', 'incelendi'] as const;

const KIMLIK = z.number().int().positive();
const SAYI = z.number().int().nonnegative();
const ISTEK_KIMLIGI = z.coerce.number<number>().int().positive().max(2_147_483_647);

export const kmAyirmaKalani = z.object({ yer: z.enum(KM_AYIRMA_YERLERI), adet: z.number().int().positive() });
// Kişinin ekranda gördüğü hesap; yazarken değişmişse 409 döner.
export const kmGorulenAyirma = z.object({ ayrilacak: SAYI, kalan: z.array(kmAyirmaKalani).max(KM_AYIRMA_YERLERI.length) });
export const kmAyirmaOnizlemesi = kmGorulenAyirma.extend({
  neden: z.enum(KM_AYRILAMAMA_NEDENLERI).nullable(),
  // Ayrılacak parçanın durduğu yerler; stokta izlenmeyen parçada boştur.
  yerler: z.array(z.object({ yer: z.string(), adet: z.number().int().positive() })),
  // Adımın başka makinede sayılmış parçası da var; onlar ayrılmaz.
  baskaMakine: z.boolean(),
});

const kisiAdi = z.string().nullable();
export const kmAyirma = z.object({
  id: KIMLIK,
  uretimEmriId: KIMLIK,
  emirNo: z.string(),
  parcaNo: z.string(),
  isEmriId: KIMLIK.nullable(),
  opNo: z.number().int().nullable(),
  makine: z.object({ id: KIMLIK, ad: z.string() }).nullable(),
  balonNo: KIMLIK,
  nominal: z.string(),
  alt: z.string().nullable(),
  ust: z.string().nullable(),
  deger: z.string().nullable(),
  nitel: z.enum(KM_NITEL_SONUCLAR).nullable(),
  olcumZamani: z.string(),
  kisi: kisiAdi,
  zaman: z.string(),
  // Kararı bekleyen parça, bugünkü sayımdan. Ayırmadan sonra sayılıp eklenenler ayrıca söylenir.
  acik: SAYI,
  sonradanSayilan: SAYI,
  kalan: z.array(kmAyirmaKalani),
  neden: z.enum(KM_AYRILAMAMA_NEDENLERI).nullable(),
});
export const kmAyirmalarCevabi = z.object({ ayirmalar: z.array(kmAyirma) });

export const kmAyirmaParametresi = z.object({ ayirmaId: ISTEK_KIMLIGI });
export const kmAyirmaAyrintisi = kmAyirma.extend({
  // Açık parçanın lotları; kartsız sayımda kart null.
  lotlar: z.array(z.object({ refakatPartisiId: KIMLIK.nullable(), etiket: z.string().nullable(), adet: z.number().int().positive() })),
  // Kalitesi çevrilebilecek, yerinde duran parça; açık olandan azsa kalanı ilerlemiştir.
  yerinde: SAYI,
  // Bunların kararı teslim alınınca verilir.
  yolda: SAYI,
  // hatali: adım sürüyor, parça kendi koluna ayrılır. red: adım bitmiş ya da sonraki adım başlamış, parça reddedilir ve uygunsuzluk açılır.
  hataliYolu: z.enum(['hatali', 'red']),
  hurdaNedenleri: z.array(z.object({ kod: z.string(), ad: z.string() })),
  kararlar: z.array(z.object({
    karar: z.enum(KM_AYIRMA_KARARLARI), adet: KIMLIK.nullable(), gerekce: z.string().nullable(), kisi: kisiAdi, zaman: z.string(),
  })),
  // Ölçümün işi ya da makinesi yazılmamışsa yeniden ayırırken seçilir.
  adimlar: z.array(z.object({ isEmriId: KIMLIK, opNo: z.number().int(), ad: z.string(), makineler: z.array(z.object({ id: KIMLIK, ad: z.string() })) })),
});

const GEREKCE = z.string().trim().min(1, 'Gerekçe yazılmalı.').max(500);
const secim = { isEmriId: ISTEK_KIMLIGI.optional(), makineId: ISTEK_KIMLIGI.optional() };
export const kmAyirmaOnizlemeSorgusu = z.object(secim);
export const kmYenidenAyirGovdesi = z.object({ ...secim, gorulen: kmGorulenAyirma });
// Karar tek lotadır; null: lotsuz sayılan. Bütün açık parçaya sağlam denirken lot seçilmez.
const LOT = ISTEK_KIMLIGI.nullable().optional();
export const kmAyirmaKarariGovdesi = z.discriminatedUnion('karar', [
  z.object({ karar: z.literal('saglam'), adet: KIMLIK, refakatPartisiId: LOT, gerekce: GEREKCE.optional() }),
  z.object({ karar: z.literal('hatali'), adet: KIMLIK, hurdaNedeniKodu: z.string().trim().min(1).max(40), refakatPartisiId: LOT, gerekce: GEREKCE.optional() }),
  z.object({ karar: z.literal('incelendi'), gerekce: GEREKCE }),
]);
export const kmAyirmaKarariCevabi = z.object({
  karar: z.enum(KM_AYIRMA_KARARLARI), acik: SAYI, uyari: z.string().nullable(),
  ncr: z.object({ kimlik: z.string(), no: z.string() }).nullable(), hedefEmir: z.object({ id: KIMLIK, emirNo: z.string() }).nullable(),
  etiketler: z.array(kararEtiketi).optional(),
});

export type KmAyirmaKalani = z.output<typeof kmAyirmaKalani>;
export type KmAyrilamamaNedeni = (typeof KM_AYRILAMAMA_NEDENLERI)[number];
export type KmAyirmaKarari = (typeof KM_AYIRMA_KARARLARI)[number];
export type KmGorulenAyirma = z.output<typeof kmGorulenAyirma>;
export type KmAyirmaOnizlemesi = z.output<typeof kmAyirmaOnizlemesi>;
export type KmAyirma = z.output<typeof kmAyirma>;
export type KmAyirmalarCevabi = z.output<typeof kmAyirmalarCevabi>;
export type KmAyirmaAyrintisi = z.output<typeof kmAyirmaAyrintisi>;
export type KmAyirmaKarariGovdesi = z.output<typeof kmAyirmaKarariGovdesi>;
export type KmYenidenAyirGovdesi = z.output<typeof kmYenidenAyirGovdesi>;
export type KmAyirmaKarariCevabi = z.output<typeof kmAyirmaKarariCevabi>;
