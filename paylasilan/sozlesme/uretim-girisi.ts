import { z } from 'zod';
import { listeCevapSemasi, sayfaSorguAlanlari } from '../liste.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';
import { ELLE_NEDEN_EN_COK } from './elle-hareket.ts';
import { fasonMalzemeCevabi, fasonMalzemeKalemi } from './stok.ts';
import { HUCRE_TURLERI, TELAFI_KIPLERI, URETIM_GIRISI_ARAMA_SINIRI, URETIM_GIRISI_SORUNLARI, URETIM_GIRISI_SUZGECLERI } from './uretim-girisi-sabitleri.ts';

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
// ayrinti: kısaltılmış nedenin tamamı; kısaltma yoksa null. oneri: sorunu gideren sağlam toplamı; hücreye yazılamıyorsa ya da bilinmiyorsa null.
export const uretimGirisiSorunu = z.strictObject({ tur: z.enum(URETIM_GIRISI_SORUNLARI), metin: z.string(), ayrinti: z.string().nullable(), bilgi: z.boolean(), oneri: SAYI.nonnegative().nullable() });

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
  // Toplamı buradan yazılamayan operasyonda neden.
  kilit: z.string().nullable(),
  // Yalnız fasonda: dönen ya da hasarlı hücresi tek başına yazılamıyorsa neden.
  donenKilidi: z.string().nullable(),
  hasarliKilidi: z.string().nullable(),
  // SmartES'in saydığı operasyonda CORE'un SmartES'ten farkı olarak yazılmış, SmartES'e girilmesi beklenen net sağlam ve hurda; yoksa null.
  acikTelafi: z.strictObject({ saglam: SAYI, hurda: SAYI }).nullable(),
  // 5381: bu operasyonda katılacak parçalar ve ne bekledikleri; sorun değildir, girişi engellemez.
  katilacak: z.strictObject({ adet: SAYI, metin: z.string() }).nullable(),
  // Gelenin hepsi yazılmış, operasyon açık: adet değiştirmeden bitirilebilir.
  bitirilmedi: z.boolean(),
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
  kaynak: z.enum(['terminal', 'elle', 'smartes', 'gecmis', 'telafi', 'fason']).nullable(),
  kisi: z.string(),
  zaman: zamanSemasi,
  // Firması seçilmeden yazılmış gidiş ya da dönüşte; ötekilerde null.
  firmaNotu: z.string().nullable(),
});
export const uretimGirisiKayitlariCevabi = z.strictObject({
  emirNo: z.string(), opNo: SAYI, ad: z.string(),
  // En yeni üstte.
  kayitlar: z.array(uretimGirisiKaydi),
  // SmartES'in saydığı operasyonda CORE'dan yazılan farklar ve hangi sayımla kapandıkları; en yeni üstte.
  telafiler: z.array(z.strictObject({
    id: KIMLIK, tur: z.enum(['saglam', 'hurda']), adet: SAYI, acik: SAYI, kip: z.enum(TELAFI_KIPLERI), neden: z.string(), kisi: z.string(), zaman: zamanSemasi,
    // sayim: kapatan SmartES sayımı; null ise kişi toplamı sonradan ters yönde değiştirmiştir.
    kapanislar: z.array(z.strictObject({ adet: SAYI, sayim: SAYI.nullable(), zaman: zamanSemasi })),
  })),
});

// D2: hücrelere yazılan doğru toplamlar. eski, kişinin ekranda gördüğü sayıdır (sayım yoksa null): değiştiyse 409, hiçbir şey yazılmaz.
// Fark, artışta elle giriş, azalışta düzeltme olarak yazılır. Kontrol aynı yolu ara noktada koşar ve geri alır.
const ADET = z.number().int('Adet tam sayı olmalı.').nonnegative('Adet eksi olamaz.').max(2147483647);
const toplam = z.strictObject({ eski: ADET.nullable(), yeni: ADET });
export const URETIM_GIRISI_EN_COK_DEGISIKLIK = 200;
export const uretimGirisiKontrolGovdesi = z.strictObject({
  operasyonlar: z.array(z.strictObject({
    isEmriId: KIMLIK, giden: toplam.optional(), saglam: toplam.optional(), hurda: toplam.optional(),
    // Dönüşün hizmet siparişi satırı ve gideni azalan parçanın döneceği yer: kendiliğinden bulunamıyorsa kişi seçer (uretimGirisiSecimi).
    siparisSatirId: KIMLIK.optional(), hedefKonumId: KIMLIK.optional(),
    // İlk operasyonu fason işin dönüşünde, gönderirken stoktan düşülmemiş malzeme için verilen cevap (uretimGirisiSecimi, tur malzeme).
    malzemeler: z.array(fasonMalzemeCevabi).max(50).optional(),
    // Firması seçilmemiş fasonun gidişi firmayla birlikte yazılır; fasonIsaretle: fason işaretsiz tedarikçiyi işaretleme onayı.
    // firmasiz: firma henüz belli değil; parça firmasız gider ya da döner, firma sonradan seçilir.
    firmaId: KIMLIK.optional(), fasonIsaretle: z.boolean().optional(), firmasiz: z.literal(true).optional(),
    // SmartES'in saydığı operasyonda fark SmartES'e sonra girilecek mi, hiç girilmeyecek mi; hazır seçim yoktur, gerekiyorsa sorulur.
    telafi: z.enum(TELAFI_KIPLERI).optional(),
    // true: gelenin hepsi yazılınca operasyonu bitir; false: açık bırak. Verilmezse kural karar verir: hatalı parça beklenmiyorsa biter.
    // Yalnız bitirmek için görülen toplamlar değişmeden gelir (eski = yeni): kişi görmediği sayıyla bitirmesin.
    bitir: z.boolean().optional(),
  }).refine((o) => HUCRE_TURLERI.some((t) => o[t] !== undefined), { message: 'Toplam yazın.' })
    .refine((o) => o.firmaId === undefined || o.firmasiz === undefined, { message: 'Firma ya seçilir ya da boş geçilir.', path: ['firmaId'] })
    .refine((o) => o.bitir !== true || (o.saglam !== undefined && o.hurda !== undefined), { message: 'Bitirirken görülen toplamların hepsi gelir.', path: ['bitir'] })).min(1).max(URETIM_GIRISI_EN_COK_DEGISIKLIK),
  // Sağlam ya da hurda artışında zorunlu; fasonda sorulmaz.
  operatorId: KIMLIK.nullable(),
  // Tesis günü; boşsa kayıt anı.
  tarih: tarihSemasi.nullable(),
  // Azaltmada ve SmartES'in saydığı operasyonda zorunlu.
  neden: z.string().trim().max(ELLE_NEDEN_EN_COK).nullable(),
  hurdaNedeniId: KIMLIK.nullable(),
}).refine((g) => new Set(g.operasyonlar.map((o) => o.isEmriId)).size === g.operasyonlar.length, { message: 'Operasyon bir kez yazılır.', path: ['operasyonlar'] });
const engel = z.strictObject({ isEmriId: KIMLIK, metin: z.string() });
// onaylanan: kontrol penceresinde görülen engeller; kayıtta yenisi çıkarsa 409.
export const uretimGirisiKaydetGovdesi = uretimGirisiKontrolGovdesi.safeExtend({ onaylanan: z.array(engel).max(1000) });
export const uretimGirisiKontrolCevabi = z.strictObject({
  engeller: z.array(engel),
  uyarilar: z.array(z.string()),
  // Azaltmada düşürülecek kayıtlar (fasonda gidişler).
  dusulen: z.array(z.strictObject({
    isEmriId: KIMLIK, tur: z.enum(HUCRE_TURLERI), kisi: z.string(), zaman: zamanSemasi, lot: z.string().nullable(), eski: SAYI, yeni: SAYI,
  })),
  // Bitmişken açılıp yeniden biten operasyonlar.
  yenidenAcilan: z.array(KIMLIK),
  // Gelenin hepsi yazılıyor ama hatalı parçanın katılması bekleniyor: kendiliğinden bitmez. bitirilebilir: kişi beklemeden bitirebilir.
  bekleyen: z.array(z.strictObject({ isEmriId: KIMLIK, opNo: SAYI, adet: SAYI, metin: z.string(), bitirilebilir: z.boolean() })),
  // Emrin operasyonlarının kayıttan önceki ve sonraki hâli; yalnız değişen operasyonlar.
  operasyonlar: z.array(z.strictObject({
    emirId: KIMLIK, emirNo: z.string(), parca: z.string().nullable(), isEmriId: KIMLIK, opNo: SAYI, ad: z.string(),
    once: z.strictObject({ gelen: SAYI.nullable(), saglam: SAYI.nullable(), hurda: SAYI.nullable(), kalan: SAYI.nullable(), bitti: z.boolean() }),
    sonra: z.strictObject({ gelen: SAYI.nullable(), saglam: SAYI.nullable(), hurda: SAYI.nullable(), kalan: SAYI.nullable(), bitti: z.boolean() }),
  })),
  // Stokta malzeme başına net değişim (stok hareketlerinden).
  stok: z.array(z.strictObject({ emirId: KIMLIK, malzemeId: KIMLIK, malzeme: z.string(), birim: z.string(), fark: z.string() })),
});
// Kaydın tamamlanması için kişinin seçmesi gereken: ret cevabının ayrıntısında gelir, seçilince kontrol yeniden koşar.
export const uretimGirisiSecimi = z.discriminatedUnion('tur', [
  z.strictObject({ tur: z.literal('siparis'), isEmriId: KIMLIK, secenekler: z.array(z.strictObject({ id: KIMLIK, ad: z.string() })) }),
  z.strictObject({ tur: z.literal('yer'), isEmriId: KIMLIK }),
  z.strictObject({ tur: z.literal('malzeme'), isEmriId: KIMLIK, kalem: fasonMalzemeKalemi }),
  z.strictObject({ tur: z.literal('telafi'), isEmriId: KIMLIK }),
  // siparis: işin fason siparişi; tedarikçisi öneridir.
  z.strictObject({
    tur: z.literal('firma'), isEmriId: KIMLIK,
    siparis: z.strictObject({ no: z.string().nullable(), firmaId: KIMLIK.nullable(), tedarikciAdi: z.string().nullable() }).nullable(),
  }),
]);
export const uretimGirisiKaydetCevabi = z.strictObject({ yazilan: SAYI, bitirilen: SAYI, uyarilar: z.array(z.string()) });

export type UretimGirisiKontrolGirdisi = z.output<typeof uretimGirisiKontrolGovdesi>;
export type UretimGirisiKaydetGirdisi = z.output<typeof uretimGirisiKaydetGovdesi>;
export type UretimGirisiKontrolCevabi = z.output<typeof uretimGirisiKontrolCevabi>;
export type UretimGirisiSecimi = z.output<typeof uretimGirisiSecimi>;
export type UretimGirisiKaydetCevabi = z.output<typeof uretimGirisiKaydetCevabi>;
export type UretimGirisiSorgusu = z.output<typeof uretimGirisiSorgusu>;
export type UretimGirisiSorunu = z.output<typeof uretimGirisiSorunu>;
export type UretimGirisiOperasyonu = z.output<typeof uretimGirisiOperasyonu>;
export type UretimGirisiEmri = z.output<typeof uretimGirisiEmri>;
export type UretimGirisiCevabi = z.output<typeof uretimGirisiCevabi>;
export type UretimGirisiKaydi = z.output<typeof uretimGirisiKaydi>;
export type UretimGirisiKayitlariCevabi = z.output<typeof uretimGirisiKayitlariCevabi>;
