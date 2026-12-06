import { z } from 'zod';
import { zamanSemasi } from '../zaman.ts';

// 4248 E1: Üretim akışında web'den saatle üretim girişi ve girişin nedenle düzeltilmesi (madde 3 a, 4 a).
// Giriş terminal komutlarından geçer: adım başlangıç anında başlar, bitiş anında hurda sayılır ve sağlam adetle biter. Süre ve son adım
// olağandır; terminalde açık adıma giriş reddedilir. Düzeltme (yeni adetler, zorunlu neden) ayrı dilimdir (E1b).

const TAM_SAYI_UST = 2147483647;
const KIMLIK = z.number().int().positive().max(TAM_SAYI_UST);
const ADET = z.number().int('Adet tam sayı olmalı.').nonnegative('Adet eksi olamaz.').max(TAM_SAYI_UST);
export const ELLE_NEDEN_EN_COK = 500;

export const elleHareketGovdesi = z.object({
  isEmriId: KIMLIK,
  baslangic: zamanSemasi,
  bitis: zamanSemasi,
  saglam: ADET,
  hurda: ADET,
  hurdaNedeniId: KIMLIK.nullable(),
  operatorId: KIMLIK,
  makineId: KIMLIK.nullable(),
  not: z.string().trim().max(ELLE_NEDEN_EN_COK).nullable(),
}).strict();

export const elleHareketCevabi = z.object({ hareketId: z.number().int(), uyari: z.string().nullable() });

export type ElleHareketGirdisi = z.output<typeof elleHareketGovdesi>;
export type ElleHareketGovdesi = z.input<typeof elleHareketGovdesi>;
export type ElleHareketCevabi = z.output<typeof elleHareketCevabi>;
