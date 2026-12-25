import { z } from 'zod';
import { listeCevapSemasi, listeSorguAlanlari } from '../liste.ts';
import { zamanSemasi } from '../zaman.ts';

// 4760: SmartES'te ilerlemiş emrin CORE'a eşitlenmesi. Önizleme hiçbir şey yazmaz; yazma, kişinin gördüğü önizlemeyi onaylar. engel dolu satır seçilemez, nedeni metindedir.
// Miktarlar stok biriminde ondalıklı metin, adetler parçadır.

const tam = z.number().int();

export const devreyeListeSorgusu = z.object({ ...listeSorguAlanlari(['emir', 'smartes', 'fark', 'gecmis', 'durum']), ara: z.string().trim().max(60).optional() });
export type DevreyeListeSorgusu = z.input<typeof devreyeListeSorgusu>;
export const devreyeListeSatiri = z.object({
  uretimEmriId: tam, emirNo: z.string(), smartesNo: z.string().nullable(), urunKod: z.string().nullable(), urunAd: z.string().nullable(),
  // Yazılabilir sayım farklarının toplamı; okuma sürüyorsa engelde neden durur, adet sayılmaz.
  fark: tam,
  // Karara bağlanmamış geçmiş adet (adımların en büyüğü).
  gecmis: tam,
  // Daha önce devreye alınmış, önerisinin bir kısmı yazılmamış ya da geçmiş adedi sonradan değişmiş.
  kalan: z.boolean(),
  // İkinci kişinin onayını bekleyen istek var.
  onayBekliyor: z.boolean(),
  engel: z.string().nullable(),
});
export type DevreyeListeSatiri = z.output<typeof devreyeListeSatiri>;
export const devreyeListeCevabi = listeCevapSemasi(devreyeListeSatiri);
export type DevreyeListeCevabi = z.output<typeof devreyeListeCevabi>;

export const devreyeParametresi = z.object({ uretimEmriId: z.coerce.number<number>().int().positive() });
const secim = (kalip: RegExp, ileti: string) => z.string().max(4000).regex(kalip, ileti);
const FARK = secim(/^(\d{1,9}:\d{1,9}(,\d{1,9}:\d{1,9}){0,99})?$/, 'Fark seçimi okunamadı.');
const GIRDI = secim(/^(\d{1,9}:\d{1,9}:\d{1,9}(:\d{1,9}:\d{1,9})?(,\d{1,9}:\d{1,9}:\d{1,9}(:\d{1,9}:\d{1,9})?){0,99})?$/, 'Hammadde seçimi okunamadı.');
const ON = secim(/^(\d{1,9}:\d{1,9}:\d{1,9}(,\d{1,9}:\d{1,9}:\d{1,9}){0,99})?$/, 'Ara parça seçimi okunamadı.');
const BITMIS = secim(/^(\d{1,9}(:\d{1,9})?)?$/, 'Bitmiş parça seçimi okunamadı.');
// farklar: hesaba katılacak sayım farkları, "iş emri:adet" (virgülle). Verilmezse yazılabilir farkların tamamı katılır; boş metin hiçbiri.
// girdiler: önerisi değiştirilen hammadde satırları, "iş emri:malzeme:adet" ve istenirse ":konum:lot" (lotsuzda 0); adet 0 satırı çıkarır.
// onler: önerisi değiştirilen ara parça satırları, "iş emri:önceki OP:adet". Listede olmayan satır önerilen adediyle kalır.
// bitmis: önerisi değiştirilen bitmiş parça, "adet" ve istenirse ":konum"; adet 0 satırı çıkarır.
export const devreyeSorgusu = z.object({ farklar: FARK.optional(), girdiler: GIRDI.optional(), onler: ON.optional(), bitmis: BITMIS.optional() });
export type DevreyeSecimi = z.output<typeof devreyeSorgusu>;

const yer = { konumId: tam, konum: z.string(), partiId: tam.nullable(), lotNo: z.string().nullable(), eldeki: z.string() };
const kaynak = z.object({ ...yer, miktar: z.string() });
export type DevreyeKaynagi = z.output<typeof kaynak>;
const aday = z.object(yer);
export type DevreyeAdayi = z.output<typeof aday>;

export const devreyeAdimi = z.object({
  isEmriId: tam, opNo: tam, ad: z.string(),
  // SmartES satırı olmayan adımda (fason, CORE'da sayılan) smartes ve fark null'dır.
  smartes: tam.nullable(), core: tam, bekleyen: tam, fark: tam.nullable(),
  // SmartES'ten gelip CORE'da reddedilmiş adet; farkın içindedir, kişi görerek karar verir.
  reddedilen: tam,
  // 4851: tezgâhta terminal işi çalışırken gelip "Yazma, terminalde sayıldı" denen adet; farkın içinde değildir.
  terminalde: tam,
  // Hesaba katılan fark (0: katılmadı).
  secilen: tam, engel: z.string().nullable(),
});
export type DevreyeAdimi = z.output<typeof devreyeAdimi>;

export const devreyeGirdisi = z.object({
  isEmriId: tam, opNo: tam, adimAd: z.string(), malzemeId: tam, kod: z.string().nullable(), ad: z.string().nullable(), birim: z.string().nullable(),
  // onerilen: girdisi düşülmemiş geçmiş parça; adet: hesaba katılan (0: satır çıkarıldı). ihtiyac: adedin reçete miktarı; verilen: emre elle
  // verilmiş olandan düşülen; miktar: düşülecek.
  onerilen: tam, adet: tam, ihtiyac: z.string(), verilen: z.string(), miktar: z.string(),
  // adaylar: miktarın alınabileceği yerler; kişi birini seçerse yalnız oradan düşer.
  kaynaklar: z.array(kaynak), adaylar: z.array(aday), eksik: z.string().nullable(),
  sonSayim: zamanSemasi.nullable(), acilisGirisi: zamanSemasi.nullable(), engel: z.string().nullable(),
});
export type DevreyeGirdisi = z.output<typeof devreyeGirdisi>;

export const devreyeAraParca = z.object({
  isEmriId: tam, opNo: tam, adimAd: z.string(), oncekiOpNo: tam, fason: z.boolean(),
  malzemeId: tam.nullable(), kod: z.string().nullable(), ad: z.string().nullable(), birim: z.string().nullable(), statuAd: z.string().nullable(),
  // eksik: stoğa girecek; fazla: sonraki adımda sayıldığı hâlde önünde duran, düşülecek parça.
  // onerilen: hesaplanan adet; hesaplanamayan (birleşme) satırda null, adedi kişi yazar. adet 0: satır çıkarıldı.
  yon: z.enum(['eksik', 'fazla']), onerilen: tam.nullable(), adet: tam.nullable(), miktar: z.string().nullable(),
  olmali: tam.nullable(), var: tam.nullable(),
  konum: z.string().nullable(), kaynaklar: z.array(kaynak), yetmeyen: z.string().nullable(), uyarilar: z.array(z.string()), engel: z.string().nullable(),
});
export type DevreyeAraParca = z.output<typeof devreyeAraParca>;

export const devreyeBitmisParca = z.object({
  isEmriId: tam, opNo: tam, adimAd: z.string(), malzemeId: tam, kod: z.string().nullable(), ad: z.string().nullable(), birim: z.string().nullable(),
  // onerilen: son adımdan çıkmış, karara bağlanmamış parça; adet: hesaba katılan (0: satır çıkarıldı). girilmis: emrin ürününden sayım dışı
  // yolla (elle, doğrudan sevk) depoya zaten girmiş, önerilenden düşülmüş adet.
  onerilen: tam, adet: tam, girilmis: tam,
  // Gireceği yer; seçilmediyse son adımın istasyonu.
  konumId: tam.nullable(), konum: z.string().nullable(), engel: z.string().nullable(),
});
export type DevreyeBitmisParca = z.output<typeof devreyeBitmisParca>;

// dus: hammadde CORE stoğunda duruyor, düşülür. dusme: depo sonradan sayılmış; hareket yazılmaz, adet karara bağlanmış sayılır.
export const DEVREYE_HAMMADDE = ['dus', 'dusme'] as const;
export type DevreyeHammadde = (typeof DEVREYE_HAMMADDE)[number];
// gir: bitmiş parça seçilen yere girer. girme: parça depoda zaten kayıtlı ya da sevk edilmiş; hareket yazılmaz, adet karara bağlanmış sayılır.
export const DEVREYE_BITMIS = ['gir', 'girme'] as const;
export type DevreyeBitmisKarari = (typeof DEVREYE_BITMIS)[number];

// İkinci kişinin onayını bekleyen istek. engel: hazırlandığından beri değiştiği ya da şu an hesaplanamadığı için onaylanamıyorsa nedeni.
export const devreyeIstegi = z.object({
  id: tam, zaman: zamanSemasi, hazirlayanAd: z.string().nullable(), benim: z.boolean(), gerekce: z.string(),
  hammadde: z.enum(DEVREYE_HAMMADDE).nullable(), bitmisKarari: z.enum(DEVREYE_BITMIS).nullable(), engel: z.string().nullable(),
});
export type DevreyeIstegi = z.output<typeof devreyeIstegi>;

export const devreyeOnizlemesi = z.object({
  uretimEmriId: tam, emirNo: z.string(), smartesNo: z.string().nullable(), urunKod: z.string().nullable(), urunAd: z.string().nullable(), adet: tam,
  // Emrin tamamı hesaplanamıyorsa nedeni; o zaman stok bölümleri boştur.
  engel: z.string().nullable(),
  adimlar: z.array(devreyeAdimi), girdiler: z.array(devreyeGirdisi), araParcalar: z.array(devreyeAraParca), bitmis: devreyeBitmisParca.nullable(),
  // Yazılacakların özeti: yazma isteği bunu geri gönderir, arada sayı ya da kaynak değiştiyse yazılmaz.
  ozet: z.string(),
  // Yazma ikinci kişinin onayına mı bağlı (ayar).
  ikinciOnay: z.boolean(),
  // Bekleyen istek varsa önizleme sorgudaki seçimi değil, istekteki seçimi güncel sayılarla hesaplar.
  istek: devreyeIstegi.nullable(),
  // Emrin son isteği reddedildiyse nedeni; yeni istek ya da devreye alma gelince kalkar.
  sonRet: z.object({ zaman: zamanSemasi, kisiAd: z.string().nullable(), neden: z.string() }).nullable(),
});
export type DevreyeOnizlemesi = z.output<typeof devreyeOnizlemesi>;

const gerekce = z.string().trim().min(1, 'Gerekçe yazın.').max(200);
export const devreyeYazGovdesi = z.object({
  farklar: FARK, girdiler: GIRDI, onler: ON, bitmis: BITMIS, ozet: z.string().length(64),
  // Hammadde ve bitmiş parça cevabı, satırı yazılacaksa zorunlu, yoksa null.
  hammadde: z.enum(DEVREYE_HAMMADDE).nullable(), bitmisKarari: z.enum(DEVREYE_BITMIS).nullable(), gerekce,
});
export type DevreyeYazGovdesi = z.input<typeof devreyeYazGovdesi>;
export const devreyeYazCevabi = z.object({ id: tam });

// Onaylayan kendi ekranında gördüğünü onaylar; reddeden nedenini yazar.
export const devreyeIstekParametresi = devreyeParametresi.extend({ istekId: z.coerce.number<number>().int().positive() });
export const devreyeOnayGovdesi = z.object({ ozet: z.string().length(64) });
export type DevreyeOnayGovdesi = z.input<typeof devreyeOnayGovdesi>;
export const devreyeRetGovdesi = z.object({ gerekce });
export type DevreyeRetGovdesi = z.input<typeof devreyeRetGovdesi>;

// Emrin geri alınmamış son devreye almasının geri alma penceresi. engeller: basınca reddedilecek nedenler; uyarilar durdurmaz.
// sayilanlar: dönecek malzemelerden devreye almadan sonra depoda sayılanlar; varsa kişi işaretleyip onaylar.
export const devreyeGeriAlmaOnizlemesi = z.object({
  devreyeAlmaId: tam, emirNo: z.string(), engeller: z.array(z.string()), uyarilar: z.array(z.string()),
  sayilanlar: z.array(z.object({ malzeme: z.string(), sonSayim: zamanSemasi })),
});
export type DevreyeGeriAlmaOnizlemesi = z.output<typeof devreyeGeriAlmaOnizlemesi>;
export const devreyeGeriAlGovdesi = z.object({ devreyeAlmaId: tam.positive(), gerekce, sayimOnayi: z.boolean() });
export type DevreyeGeriAlGovdesi = z.input<typeof devreyeGeriAlGovdesi>;

// Yazdıktan sonra emrin takılı SmartES sayımları yeniden denenir. toplam: denemeden önce bekleyen kayıt.
export const devreyeSayimCevabi = z.object({
  toplam: tam, yazilan: tam, bekleyen: tam, nedenler: z.array(z.object({ neden: z.string(), sayi: tam })),
});
export type DevreyeSayimCevabi = z.output<typeof devreyeSayimCevabi>;

export const DEVREYE_SATIR_TURLERI = ['fark', 'girdi', 'eksik', 'fazla', 'bitmis'] as const;
export const devreyeKaydi = z.object({
  id: tam, zaman: zamanSemasi, kisiAd: z.string().nullable(),
  // İkinci kişi onayıyla yazıldıysa hazırlayan; kisiAd onaylayandır.
  onayli: z.boolean(), hazirlayanAd: z.string().nullable(), gerekce: z.string(), hammadde: z.enum(DEVREYE_HAMMADDE).nullable(),
  bitmisKarari: z.enum(DEVREYE_BITMIS).nullable(),
  geriAlma: z.object({ zaman: zamanSemasi, kisiAd: z.string().nullable(), gerekce: z.string() }).nullable(),
  satirlar: z.array(z.object({
    tur: z.enum(DEVREYE_SATIR_TURLERI), opNo: tam, oncekiOpNo: tam.nullable(), adet: tam, miktar: z.string().nullable(),
    malzeme: z.string().nullable(), birim: z.string().nullable(),
  })),
});
export type DevreyeKaydi = z.output<typeof devreyeKaydi>;
export const devreyeKayitlariCevabi = z.object({ kayitlar: z.array(devreyeKaydi) });
export type DevreyeKayitlariCevabi = z.output<typeof devreyeKayitlariCevabi>;

// Emrin SmartES hücresindeki devreye alma durumu; adet taşımaz.
export const DEVREYE_DURUMLARI = ['bekliyor', 'onay-bekliyor'] as const;
export type DevreyeDurumu = (typeof DEVREYE_DURUMLARI)[number];
