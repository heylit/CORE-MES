import { z } from 'zod';
import { tarihSemasi } from '../zaman.ts';

// 4318: yöneticiye haftalık üretim raporu (Pazartesi-Pazar, tesis saati). Yalnız sayım ve emir/parça adı; para yok.
// Hafta ISO biçimindedir (2026-W49); verilmezse geçen hafta.

const KIMLIK = z.number().int().positive().max(2147483647);
const sayi = z.number().int().nonnegative();
export const HAFTA_DESENI = /^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/;

export const haftalikRaporSorgusu = z.object({ hafta: z.string().regex(HAFTA_DESENI).optional() }).strict();
export type HaftalikRaporSorgusu = z.output<typeof haftalikRaporSorgusu>;

export const haftalikRaporCevabi = z.object({
  hafta: z.string().regex(HAFTA_DESENI),
  baslangic: tarihSemasi,
  bitis: tarihSemasi,
  // Gezinme: önceki hafta her zaman, sonraki hafta yalnız bitmiş haftaysa.
  onceki: z.string().regex(HAFTA_DESENI),
  sonraki: z.string().regex(HAFTA_DESENI).nullable(),
  ozet: z.object({
    tamamlanan: sayi,
    // Zamanında biten / termini olan tamamlanan; termini olan yoksa null.
    zamaninda: z.number().min(0).max(1).nullable(),
    terminiYok: sayi,
    saglam: sayi.nullable(),
    hurda: sayi.nullable(),
    bitenAdim: sayi,
    // Hafta sonu itibarıyla Gecikti ve sonrasındaki açık takip; gecikme tablosu okunamazsa null.
    geciken: sayi.nullable(),
    nedensiz: sayi.nullable(),
  }),
  tamamlananlar: z.array(z.object({
    emirId: KIMLIK, emirNo: z.string(), parca: z.string().nullable(), adet: sayi, saglam: sayi.nullable(), hurda: sayi.nullable(),
    termin: tarihSemasi.nullable(), bitis: tarihSemasi,
    // Bitiş günü eksi termin (gün); termini yoksa null. Eksi erken, artı geç.
    sapma: z.number().int().nullable(),
  })),
  gecikenGruplari: z.array(z.object({ ad: z.string(), sayi })),
  gecikenler: z.array(z.object({ kaynakAdi: z.string(), no: z.string(), baslik: z.string(), yol: z.string(), gecikmeGun: sayi.nullable(), neden: z.string().nullable() })),
  gelecek: z.array(z.object({
    emirId: KIMLIK, emirNo: z.string(), parca: z.string().nullable(), termin: tarihSemasi, kalanAdim: sayi, planBitis: tarihSemasi.nullable(),
    // Plan bitişi termini aşıyor.
    risk: z.boolean(),
  })),
  istasyonlar: z.array(z.object({ ad: z.string(), adim: sayi })),
});
export type HaftalikRaporCevabi = z.output<typeof haftalikRaporCevabi>;
