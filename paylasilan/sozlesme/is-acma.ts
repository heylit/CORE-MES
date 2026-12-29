import { z } from 'zod';
import { EMIR_DURUMLARI, HATALI_KARARLARI } from './uretim-emirleri.ts';

// Emir seçerek iş açma penceresi: yeniden işleme, telafi ve ek adımın hangisi bu emirde açılır, açılmıyorsa neden.
const KIMLIK = z.number().int().positive();

export const IS_ACMA_ARAMA_SINIRI = 30;
export const isAcmaAramaSorgusu = z.object({ ara: z.string().trim().max(60).optional() }).strict();
const emirSatiri = z.object({
  id: KIMLIK, emirNo: z.string(), parcaNo: z.string(), parcaAd: z.string(), adet: z.number().int(), durum: z.enum(EMIR_DURUMLARI), arsiv: z.boolean(),
  // Bölünen ya da ayrılan partinin üst emri; kök emirde null.
  ustEmirNo: z.string().nullable(),
  // Yalnız siparişi okuyabilene dolu gelir.
  siparis: z.object({ no: z.string(), musteri: z.string().nullable() }).nullable(),
});
export const isAcmaAramaCevabi = z.object({ emirler: z.array(emirSatiri), dahaVar: z.boolean() });

// parti: iş açık partilerden birinde açılır. uygunsuzluk: emir bitti, stoktaki parça uygunsuzluk kaydıyla yeniden işlenir.
export const IS_ACMA_YOLLARI = ['form', 'parti', 'uygunsuzluk', 'yok'] as const;
const acilis = { yol: z.enum(IS_ACMA_YOLLARI), engel: z.string().nullable() };

const yazilanReworkIsi = z.object({
  ad: z.string(), operasyonTipiId: KIMLIK.nullable(), ayarSuresiDk: z.string().nullable(), birimSureDk: z.string().nullable(), aciklama: z.string().nullable(),
});

export const isAcmaCevabi = z.object({
  emir: emirSatiri.extend({ surum: z.number().int() }),
  partiler: z.array(emirSatiri.pick({ id: true, emirNo: true, adet: true, durum: true })),
  rework: z.object({
    ...acilis,
    adimlar: z.array(z.object({ isEmriId: KIMLIK, opNo: z.number().int(), ad: z.string(), engel: z.string().nullable() })),
    // Hatalı parçanın seçilebilen nedenleri; yalnız fasondan yazılan nedenler gelmez.
    nedenler: z.array(z.object({ kod: z.string(), ad: z.string() })),
    // Karar bekleyen kayıtlar ile kararı rework olup adımı başlamamış kayıtlar.
    kayitlar: z.array(z.object({
      id: KIMLIK, adet: z.number().int().positive(), opNo: z.number().int(), opAd: z.string(), neden: z.string(), karar: z.enum(HATALI_KARARLARI).nullable(),
      hedefEmir: z.object({ id: KIMLIK, emirNo: z.string(), surum: z.number().int() }),
      reworkIsEmriId: KIMLIK.nullable(), adimDolu: z.boolean(),
      // Planlamanın rework adımına yazdığı iş; adım el değmemiş duruyorsa null. adimDolu değilse makinesi ya da firması seçilmemiştir.
      yazilanIs: yazilanReworkIsi.nullable(),
      // Kalitenin açık rework önerisi: kurul imzasında ya da planlama onayında; önerisiz kayıtta null.
      oneri: z.enum(['imzada', 'bekliyor']).nullable(),
    })),
  }),
  ekAdim: z.object(acilis),
});
export type IsAcmaEmri = z.output<typeof emirSatiri>;
export type IsAcmaAramaCevabi = z.output<typeof isAcmaAramaCevabi>;
export type IsAcmaCevabi = z.output<typeof isAcmaCevabi>;
export type YazilanReworkIsi = z.output<typeof yazilanReworkIsi>;
export type IsAcmaYolu = (typeof IS_ACMA_YOLLARI)[number];
