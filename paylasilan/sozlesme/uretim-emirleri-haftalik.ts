import { z } from 'zod';
import { tarihSemasi } from '../zaman.ts';

// 4318: yöneticiye haftalık üretim raporu (Pazartesi-Pazar, tesis saati). Yalnız sayım ve emir/parça adı; para yok.
// Hafta ISO biçimindedir (2026-W49); verilmezse geçen hafta.

const KIMLIK = z.number().int().positive().max(2147483647);
const sayi = z.number().int().nonnegative();
export const HAFTA_DESENI = /^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/;

export const haftalikRaporSorgusu = z.object({ hafta: z.string().regex(HAFTA_DESENI).optional() }).strict();
export type HaftalikRaporSorgusu = z.output<typeof haftalikRaporSorgusu>;

// 4712: haftanın üretim hedefi. Günün hedefi Günlük hedef sayfasının gün başı planıdır; haftanınki iş başına, ertesi güne kalan parça bir kez
// sayılarak. Adetler operasyon adedidir. Hedefi olmayan yerde null ve neden; hedefi olmayan işlerin adedi `hedefsiz`dedir, orana girmez.
// Yapılan nettir: önceki günün sayımı geri alınırsa gün eksiye düşebilir.
const netAdet = z.number().int();
const hedefHucresi = z.object({ hedef: sayi.nullable(), yapilan: netAdet, hedefsiz: netAdet, neden: z.string().nullable() });
export const HEDEF_GUN_HALLERI = ['kayit', 'kayit-yok', 'plansiz', 'gelecek'] as const;
export const haftalikHedefSemasi = z.object({
  // Hedefin ilk kaydedildiği gün; öncesi sonradan hesaplanamaz.
  ilkKayit: tarihSemasi.nullable(),
  hedef: sayi.nullable(), yapilan: netAdet, hedefsiz: netAdet,
  // Ertesi güne kaldığı için birden çok günün hedefinde olan, haftanın hedefinde bir kez sayılan adet.
  devreden: sayi,
  gunler: z.array(hedefHucresi.extend({ tarih: tarihSemasi, hal: z.enum(HEDEF_GUN_HALLERI) })),
  // Makine ve kişi satırları iki ayrı görünümdür, toplanmaz. Haftada işi olmayan kaynak gelmez.
  kaynaklar: z.array(z.object({
    tur: z.enum(['makine', 'kisi']), id: KIMLIK, kod: z.string(), ad: z.string(), istasyon: z.string().nullable(), makineler: z.array(z.string()),
    hedef: sayi.nullable(), yapilan: netAdet, hedefsiz: netAdet, devreden: sayi, gunler: z.array(hedefHucresi),
  })),
  // Hedefin en çok altında kalan işler; yapılan, işin haftadaki bütün adedidir.
  eksikler: z.array(z.object({
    isEmriId: KIMLIK, emirId: KIMLIK, emirNo: z.string(), parca: z.string().nullable(), opNo: z.number().int(), opAd: z.string(), kaynak: z.string(),
    hedef: sayi, yapilan: netAdet,
  })),
});
export type HaftalikHedef = z.output<typeof haftalikHedefSemasi>;

// O hafta sayılan bütün hurda (biten, süren, iptal edilen emir) ve bütün operasyonlarda sayılan adet (sağlam + hurda); düzeltmeyle eksiye
// inebilir, o zaman ve sayım yokken oran null.
const haftaHurdasiSemasi = z.object({ hurda: netAdet, sayilan: netAdet, oran: z.number().min(0).max(1).nullable() });

export const haftalikRaporCevabi = z.object({
  hafta: z.string().regex(HAFTA_DESENI),
  baslangic: tarihSemasi,
  bitis: tarihSemasi,
  // Hafta bitmediyse true: sayılar bugüne kadardır.
  suruyor: z.boolean(),
  // Gezinme: önceki hafta her zaman; sonraki hafta en çok bu hafta.
  onceki: z.string().regex(HAFTA_DESENI),
  sonraki: z.string().regex(HAFTA_DESENI).nullable(),
  ozet: z.object({
    tamamlanan: sayi,
    // Zamanında biten / termini olan tamamlanan; termini olan yoksa null.
    zamaninda: z.number().min(0).max(1).nullable(),
    terminiYok: sayi,
    saglam: sayi.nullable(),
    hurda: haftaHurdasiSemasi,
    bitenAdim: sayi,
    // Hafta sonu itibarıyla Gecikti ve sonrasındaki açık takip; gecikme tablosu okunamazsa null.
    geciken: sayi.nullable(),
    nedensiz: sayi.nullable(),
  }),
  // Okuyanın Günlük hedef yetkisi yoksa null.
  hedef: haftalikHedefSemasi.nullable(),
  // Bir önceki haftanın aynı sayıları (fark için); süren hafta tam haftayla kıyaslanmaz, null.
  oncekiOzet: z.object({
    hafta: z.string().regex(HAFTA_DESENI), tamamlanan: sayi, zamaninda: z.number().min(0).max(1).nullable(), saglam: sayi.nullable(), hurda: haftaHurdasiSemasi,
    geciken: sayi.nullable(), hedef: sayi.nullable(), yapilan: netAdet.nullable(),
  }).nullable(),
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
    planEksikAdim: sayi.optional(), planDonusuBilinmiyor: z.boolean().optional(),
    // Plan bitişi ya da (bitiş bilinmese de) planda yeri olan bir adım termini aşıyor.
    risk: z.boolean(),
  })),
  istasyonlar: z.array(z.object({ ad: z.string(), adim: sayi })),
});
export type HaftalikRaporCevabi = z.output<typeof haftalikRaporCevabi>;
