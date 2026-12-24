import { z } from 'zod';
import { zamanSemasi } from '../zaman.ts';

// 4850: SmartES'ten gelen emrin CORE'a devralınması. Emrin numarası, adımları, adetleri ve stoğu yerinde kalır; yönetim CORE'a geçer ve geri
// dönmez. sayim: SmartES'ten üretim girişi durur ya da sürer. SmartES'e hiçbir şey yazılmaz.
const tam = z.number().int();
export const SMARTES_SAYIMLARI = ['durdur', 'al'] as const;
export type SmartesSayimSecimi = (typeof SMARTES_SAYIMLARI)[number];
export const DEVRALMA_ADETLERI = ['kalsin', 'getir'] as const;
export type DevralmaAdedi = (typeof DEVRALMA_ADETLERI)[number];
const sayim = z.enum(SMARTES_SAYIMLARI);
const adet = z.enum(DEVRALMA_ADETLERI);

export const devralmaParametresi = z.object({ uretimEmriId: z.coerce.number<number>().int().positive() });
export const devralmaAdimi = z.object({
  isEmriId: tam, opNo: tam, ad: z.string(),
  // SmartES'in sayabildiği son adet; SmartES satırı olmayan adımda null. fark: smartes eksi core eksi terminalde sayıldığı için yazılmayan.
  smartes: tam.nullable(), core: tam, fark: tam.nullable(),
  // Devralınca kapanacak, yazılamamış sağlam ve fire.
  bekleyen: tam, fire: tam,
  // "SmartES adedine getir" seçilince eklenecek adet ve eklenemiyorsa nedeni.
  eklenecek: tam, engel: z.string().nullable(),
  // CORE'a yazılıp "SmartES'e sonra girilecek" denen, devralınca da kapanmayacak adet: SmartES'ten gelecek ilk adetten düşülür.
  telafi: tam,
});
export type DevralmaAdimi = z.output<typeof devralmaAdimi>;
export const devralmaOnizlemesi = z.object({
  uretimEmriId: tam, emirNo: z.string(), devralindi: z.boolean(), sayim: sayim.nullable(),
  // Son devralma ya da sayım değişikliği.
  son: z.object({ zaman: zamanSemasi, kisiAd: z.string().nullable() }).nullable(),
  adimlar: z.array(devralmaAdimi),
  // SmartES'in başlattığı, devralınca duracak işler; makinesi olmayan işte liste boştur.
  duracaklar: z.array(z.object({ opNo: tam, makineler: z.array(z.string()) })),
  // Yalnız SmartES'ten sayılan makineler (makinesiz adımda istasyon): terminal orada üretim giremez.
  terminalsiz: z.array(z.string()),
  // Kapanacak kayıt sayıları: sayım ve fire; hareket, SmartES sayımı seçimine göre.
  yazilamayan: tam, hareket: z.object({ durdur: tam, al: tam }),
  // Onay bekleyen devreye alma isteği devralınca kapanır.
  bekleyenIstek: z.boolean(),
  ozetler: z.object({ kalsin: z.string(), getir: z.string() }),
});
export type DevralmaOnizlemesi = z.output<typeof devralmaOnizlemesi>;

const gerekce = z.string().trim().min(1, 'Gerekçe zorunlu.').max(200, 'Gerekçe en çok 200 karakter.');
const ozet = z.string().regex(/^[0-9a-f]{64}$/, 'Önizleme okunamadı.');
export const devralGovdesi = z.object({ sayim, adet, gerekce, ozet }).strict();
export const sayimDegistirGovdesi = z.object({ sayim, gerekce, ozet }).strict();
export const devralmaCevabi = z.object({ uretimEmriId: tam });

export const yonetimKayitlariCevabi = z.object({
  kayitlar: z.array(z.object({
    zaman: zamanSemasi, kisiAd: z.string().nullable(), tur: z.enum(['devral', 'sayim']), sayim, adet: adet.nullable(), gerekce: z.string(), kapananSayim: tam, kapananHareket: tam,
    adimlar: z.array(z.object({
      opNo: tam, smartesAdet: tam.nullable(), coreAdet: tam, eklenen: tam, kapanan: tam, kapananFire: tam, durduruldu: z.boolean(), kalmaNedeni: z.string().nullable(),
    })),
  })),
});
export type YonetimKayitlariCevabi = z.output<typeof yonetimKayitlariCevabi>;
