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

// Bağı koparıp baştan alma: eski emir sayımlarıyla arşive gider, aynı SmartES işine SmartES'in o anki adediyle yeni emir açılır.
export const KOPMA_YERLERI = ['terminal', 'kalite', 'fason', 'stok', 'satin-alma', 'sevkiyat', 'eksik-emirler'] as const;
// yer: engelin giderileceği ekran.
export const kopmaEngeli = z.object({ metin: z.string(), yer: z.enum(KOPMA_YERLERI).nullable() });
export type KopmaEngeli = z.output<typeof kopmaEngeli>;
export const kopmaOnizlemesi = z.object({
  uretimEmriId: tam, emirNo: z.string(), engeller: z.array(kopmaEngeli),
  // Yeni emrin adedi; açılamıyorsa null. fazla: CORE'da SmartES'ten çok yazılmış, yeni emre taşınmayacak adet.
  yeniAdet: tam.nullable(),
  adimlar: z.array(z.object({ isEmriId: tam, opNo: tam, ad: z.string(), smartes: tam.nullable(), core: tam, fazla: tam })),
  araParcalar: z.array(z.object({ oncekiOpNo: tam, ad: z.string(), statu: z.string().nullable(), miktar: z.string(), birim: z.string().nullable() })),
  // yazilamayan: kapanacak sayım ve fire kaydı sayısı; yazilamayanFire: o kayıtlardaki fire adedi (yeni emre geçmez).
  kaybolanlar: z.array(z.string()), yazilamayan: tam, yazilamayanFire: tam, hareket: tam, bekleyenIstek: z.boolean(), ozet: z.string(),
});
export type KopmaOnizlemesi = z.output<typeof kopmaOnizlemesi>;
export const koparGovdesi = z.object({ gerekce, ozet, fazlaOnayi: z.boolean() }).strict();
export const koparCevabi = z.object({ yeniEmirId: tam, yeniEmirNo: z.string() });

export const yonetimKayitlariCevabi = z.object({
  kayitlar: z.array(z.object({
    zaman: zamanSemasi, kisiAd: z.string().nullable(), tur: z.enum(['devral', 'sayim']), sayim, adet: adet.nullable(), gerekce: z.string(), kapananSayim: tam, kapananHareket: tam,
    adimlar: z.array(z.object({
      opNo: tam, smartesAdet: tam.nullable(), coreAdet: tam, eklenen: tam, kapanan: tam, kapananFire: tam, durduruldu: z.boolean(), kalmaNedeni: z.string().nullable(),
    })),
  })),
  // Devralınmış emrin SmartES'teki satırları. acik: SmartES'te kapanmamış; guncellenir: adet ve kapanış SmartES'e gider (ayar açık, SmartES sayımı sürüyor).
  satirlar: z.array(z.object({
    opNo: tam, smartesNo: z.string(), acik: z.boolean(), guncellenir: z.boolean(), adimKapali: z.boolean(), sonGonderim: zamanSemasi.nullable(),
    // Sıradaki gönderimde gidecek değişiklik var; neden: son denemenin gitmeme nedeni.
    bekliyor: z.boolean(), neden: z.string().nullable(),
  })),
  // Emrin SmartES bağı koparılıp baştan alındıysa: bu emir eski ya da yeni emirdir.
  kopmalar: z.array(z.object({
    zaman: zamanSemasi, kisiAd: z.string().nullable(), gerekce: z.string(), kapananSayim: tam, kapananHareket: tam,
    eski: z.object({ id: tam, no: z.string() }), yeni: z.object({ id: tam, no: z.string() }),
    adimlar: z.array(z.object({ opNo: tam, smartesAdet: tam, coreAdet: tam, kapanan: tam, kapananFire: tam })),
  })),
});
export type YonetimKayitlariCevabi = z.output<typeof yonetimKayitlariCevabi>;
