import { z } from 'zod';
import { listeCevapSemasi, sayfaSorguAlanlari } from '../liste.ts';
import { zamanSemasi } from '../zaman.ts';
import { URETIM_GIRISI_ARAMA_SINIRI, URETIM_GIRISI_SORUNLARI, URETIM_GIRISI_SUZGECLERI } from './uretim-girisi-sabitleri.ts';

// 4770: Üretim akışı > Üretim girişi. Emir ve altında operasyonları; her operasyonda gelen, giden, sağlam, hurda ve varsa tek sorun.
// Yalnız okur. Fiyat, müşteri ve sipariş taşımaz.
const KIMLIK = z.number().int().positive().max(2147483647);
const SAYI = z.number().int();

export const uretimGirisiSorgusu = z.object({
  ...sayfaSorguAlanlari,
  suzgec: z.enum(URETIM_GIRISI_SUZGECLERI).prefault('sorunlu'),
  ara: z.string().trim().max(URETIM_GIRISI_ARAMA_SINIRI).optional(),
});

// bilgi: ilk operasyonun hedefinden az bitmesi hata olmayabilir, sıradaki SmartES sayımı kendiliğinden yazılır; yazar ama sorun sayılmaz.
// ayrinti: kısaltılmış nedenin tamamı; kısaltma yoksa null.
export const uretimGirisiSorunu = z.strictObject({ tur: z.enum(URETIM_GIRISI_SORUNLARI), metin: z.string(), ayrinti: z.string().nullable(), bilgi: z.boolean() });

export const uretimGirisiOperasyonu = z.strictObject({
  isEmriId: KIMLIK,
  opNo: SAYI,
  ad: z.string(),
  // İstasyon, fasonda firma; seçilmemişse null.
  yer: z.string().nullable(),
  makine: z.string().nullable(),
  fason: z.boolean(),
  // Üretimi SmartES'ten gelen operasyon.
  smartes: z.boolean(),
  durum: z.enum(['bekliyor', 'calisiyor', 'tamam']),
  // Bağımsız operasyonda önceki adım beklenmez: gelen ve kalan null.
  gelen: SAYI.nullable(),
  // Yalnız fasonda; hareket yoksa null.
  giden: SAYI.nullable(),
  // Fasonda dönen sağlam ve hasarlı dönen. Sayım yoksa null, sıfır yazılmaz.
  saglam: SAYI.nullable(),
  hurda: SAYI.nullable(),
  // Sağlam ve hurda dışında işlenen: karar bekleyen, hatalı ayrılan ve reddedilen.
  ayrilan: SAYI.nullable(),
  kalan: SAYI.nullable(),
  sorun: uretimGirisiSorunu.nullable(),
  // Zinciri denetlenemeyen operasyonda neden; "sorun yok" demek değildir.
  denetlenmedi: z.string().nullable(),
});
export const uretimGirisiEmri = z.strictObject({
  emirId: KIMLIK,
  emirNo: z.string(),
  parca: z.string().nullable(),
  adet: SAYI,
  smartes: z.boolean(),
  // Bitmiş, kapanış onayı bekleyen emir.
  kapanista: z.boolean(),
  biten: SAYI.nullable(),
  sorunSayisi: SAYI.nonnegative(),
  operasyonlar: z.array(uretimGirisiOperasyonu),
});
export const uretimGirisiCevabi = listeCevapSemasi(uretimGirisiEmri).extend({
  // Süzgeç başına emir sayısı: aramaya uyan bütün emirler üzerinden, sayfadan bağımsız.
  sayilar: z.record(z.enum(URETIM_GIRISI_SUZGECLERI), SAYI.nonnegative()),
  // Aynı emirlerde sorunlu ve denetlenemeyen operasyon sayısı; operasyonu olmayan emir de denetlenemeyendir.
  sorun: SAYI.nonnegative(),
  denetlenmeyen: SAYI.nonnegative(),
});

export const uretimGirisiKayitParametresi = z.object({ isEmriId: z.coerce.number<number>().int().positive().max(2147483647) });
export const URETIM_GIRISI_KAYIT_TURLERI = ['saglam', 'hurda', 'karar-bekliyor', 'red', 'hatali', 'giden', 'donen', 'donen-hurda'] as const;
export const uretimGirisiKaydi = z.strictObject({
  anahtar: z.string(),
  tur: z.enum(URETIM_GIRISI_KAYIT_TURLERI),
  adet: SAYI,
  duzeltme: z.boolean(),
  kaynak: z.enum(['terminal', 'elle', 'smartes', 'gecmis', 'fason']).nullable(),
  kisi: z.string(),
  zaman: zamanSemasi,
});
export const uretimGirisiKayitlariCevabi = z.strictObject({
  emirNo: z.string(), opNo: SAYI, ad: z.string(),
  // En yeni üstte.
  kayitlar: z.array(uretimGirisiKaydi),
});

export type UretimGirisiSorgusu = z.output<typeof uretimGirisiSorgusu>;
export type UretimGirisiSorunu = z.output<typeof uretimGirisiSorunu>;
export type UretimGirisiOperasyonu = z.output<typeof uretimGirisiOperasyonu>;
export type UretimGirisiEmri = z.output<typeof uretimGirisiEmri>;
export type UretimGirisiCevabi = z.output<typeof uretimGirisiCevabi>;
export type UretimGirisiKaydi = z.output<typeof uretimGirisiKaydi>;
export type UretimGirisiKayitlariCevabi = z.output<typeof uretimGirisiKayitlariCevabi>;
