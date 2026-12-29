import { z } from 'zod';
import { kayitIziSemasi } from '../kayit-izi.ts';
import { beklenenSurum, surumSemasi } from '../surum.ts';
import { zamanSemasi } from '../zaman.ts';
import { listeCevapSemasi, listeSorguAlanlari } from '../liste.ts';

export const YONTEMLER = ['lazer', 'nokta_vurus', 'murekkep', 'elektrokimyasal', 'etiket'] as const;
export const KOD_TURLERI = ['yok', 'qr', 'datamatrix'] as const;
export const ICERIKLER = ['seri', 'sabit'] as const;
export const SAYAC_KAPSAMLARI = ['malzeme', 'emir', 'yil'] as const;
export const BIRIM_DURUMLARI = ['saglam', 'red', 'rework', 'hurda'] as const;
export const BIRIM_OLAYLARI = ['markalandi', 'hatali_markalama', 'yeniden_yazildi', 'dogrulandi', 'red', 'rework', 'kabul', 'hurda'] as const;
// Hurdaya ayrılan parça emre yazılamadıysa nedeni.
export const HURDA_YAZILMAMA_NEDENLERI = ['emir-kapali', 'dagitilmis', 'kol', 'kilitli', 'smartes', 'yazilamiyor'] as const;
// Birimin durumunu değiştiren komutlar; markalama ve doğrulama ayrı uçtur.
export const DURUM_KOMUTLARI = ['red', 'rework', 'kabul', 'hurda'] as const;
export const SABLON_PARCALARI = ['{PARCA}', '{EMIR}', '{YY}', '{YYYY}', '{WW}', '{MM}', '{DD}', '{SEQ:5}'] as const;
export const AZAMI_ALAN = 20;
// Boş yazı tipi makinenin varsayılanıdır. Gotik (eşit kalınlıkta, tırnaksız) savunma ve havacılık çizimlerinde istenen biçimdir;
// makinedeki yazı tipi dosyasının adı program alanındadır.
export const YAZI_TIPLERI = ['gotik', 'iso_3098', 'tek_cizgi', 'nokta_matris_5x7', 'ocr_a', 'ocr_b', 'din_1451'] as const;
export const AZAMI_YAZI_YUKSEKLIGI_MM = 100;
export const AZAMI_YAZI_DERINLIGI_MM = 10;

const id = z.coerce.number<number>().int().positive().max(2147483647);
const metin = (azami: number) => z.string().trim().min(1).max(azami);
const olcu = z.number().finite();

export const idParametresi = z.object({ id });
export const emirParametresi = z.object({ emirId: id });

const yerSemasi = z.object({
  merkez: z.tuple([olcu, olcu, olcu]),
  normal: z.tuple([olcu.min(-1).max(1), olcu.min(-1).max(1), olcu.min(-1).max(1)]),
  enMm: olcu.positive().max(999999),
  boyMm: olcu.positive().max(999999),
  aciDerece: olcu.gt(-360).lt(360),
});

export const alanGovdesi = z.object({
  ad: metin(60),
  icerik: z.enum(ICERIKLER),
  sabitMetin: metin(40).nullable().prefault(null),
  kodTuru: z.enum(KOD_TURLERI).prefault('yok'),
  yontem: z.enum(YONTEMLER),
  // Yükseklik ve derinlik ayrı ölçülerdir; ikisi de istenmeyebilir.
  yaziYuksekligiMm: z.number().positive('Yazı yüksekliği 0\'dan büyük olmalı.').max(AZAMI_YAZI_YUKSEKLIGI_MM).nullable().prefault(null),
  yaziDerinligiMm: z.number().positive('Yazı derinliği 0\'dan büyük olmalı.').max(AZAMI_YAZI_DERINLIGI_MM).nullable().prefault(null),
  yaziTipi: z.enum(YAZI_TIPLERI).nullable().prefault(null),
  program: metin(40).nullable().prefault(null),
  yuzey: metin(120).nullable().prefault(null),
  yer: yerSemasi.nullable().prefault(null),
});

const tanimAlanlari = z.object({
  seriSablonu: metin(60),
  sayacKapsami: z.enum(SAYAC_KAPSAMLARI).prefault('malzeme'),
  baslangicSirasi: z.number().int().min(1).max(99999999).prefault(1),
  dogrulama: z.boolean().prefault(true),
  model: z.object({ belgeId: id, revizyon: metin(10) }).nullable().prefault(null),
  alanlar: z.array(alanGovdesi).min(1, 'En az bir marka gerekir.').max(AZAMI_ALAN),
});

// 3788: teknik resim revizyon kodu (Belge Merkezi'nin gösterdiği kod, emre 3755 ile sabitlenir). Boş tanım bütün revizyonlarda geçerlidir.
export const AZAMI_REVIZYON_KODU = 20;
const revizyonKodu = z.string().trim().min(1).max(AZAMI_REVIZYON_KODU);

// Tanımın anahtarı malzeme, operasyon, teknik resim revizyonu ve emirdir; eklendikten sonra değişmez (değişen anahtar yeni tanımdır).
// Emir verilirse tanım yalnız o emirde geçer ve revizyonu emrin revizyonudur (sunucu emirden yazar).
export const tanimEkleGovdesi = tanimAlanlari.extend({
  malzemeId: id,
  uretimEmriId: id.nullable().prefault(null),
  cizimRevizyonKodu: revizyonKodu.nullable().prefault(null),
  opNo: z.coerce.number<number>().int('Rota operasyon no tam sayı olmalı.').positive('Rota operasyon no 0\'dan büyük olmalı.').max(2147483647),
});
// emirsizOnay: değişiklik emri olmayan sürüm uyarısını gören kişi sürdürdü (4952).
export const tanimKaydetGovdesi = tanimAlanlari.extend({ ...beklenenSurum, emirsizOnay: z.boolean().optional() });

export const tanimSorgusu = z.object({ malzemeId: id.optional() });

// Pasif tanım listede kalır, seri vermez (istasyon seçiminde görünmez); geri etkinleştirilebilir.
export const tanimAktiflikGovdesi = z.object({ aktif: z.boolean(), ...beklenenSurum, emirsizOnay: z.boolean().optional() });

export const alanSemasi = z.object({
  sira: z.number().int(),
  ad: z.string(),
  icerik: z.enum(ICERIKLER),
  sabitMetin: z.string().nullable(),
  kodTuru: z.enum(KOD_TURLERI),
  yontem: z.enum(YONTEMLER),
  yaziYuksekligiMm: z.number().nullable(),
  yaziDerinligiMm: z.number().nullable(),
  yaziTipi: z.enum(YAZI_TIPLERI).nullable(),
  program: z.string().nullable(),
  yuzey: z.string().nullable(),
  yer: yerSemasi.nullable(),
});

export const tanimSemasi = z.object({
  id: z.number().int(),
  malzemeId: z.number().int(),
  // Malzeme kaydı yoksa (silinmiş ya da Aşama 2 bağı yok) boş.
  malzemeKodu: z.string().nullable(),
  opNo: z.number().int(),
  // Boşsa bütün emirlerde geçer; emir no okunur ad içindir.
  uretimEmriId: z.number().int().nullable(),
  emirNo: z.string().nullable(),
  // Boşsa bütün teknik resim revizyonlarında geçer.
  cizimRevizyonKodu: z.string().nullable(),
  seriSablonu: z.string(),
  sayacKapsami: z.enum(SAYAC_KAPSAMLARI),
  baslangicSirasi: z.number().int(),
  dogrulama: z.boolean(),
  aktif: z.boolean(),
  model: z.object({ belgeId: z.number().int(), revizyon: z.string() }).nullable(),
  alanlar: z.array(alanSemasi),
  surum: surumSemasi,
  degismeZamani: zamanSemasi,
  iz: kayitIziSemasi.optional(),
});

export const tanimlarCevabi = z.object({ tanimlar: z.array(tanimSemasi) });

// Sıradaki numaralar sayacı tüketmeden gösterilir; markalama anında sunucu yeniden hesaplar.
export const onizlemeSorgusu = z.object({ emirId: id.optional() });
export const onizlemeCevabi = z.object({ numaralar: z.array(z.string()) });

// İstasyonda seçilecek emirler: tanımın malzemesinin açık emirleri.
export const tanimEmirleriCevabi = z.object({
  emirler: z.array(z.object({ id: z.number().int(), emirNo: z.string(), adet: z.number().int(), durum: z.string() })),
});

// Emir araması (Tanımlar ve markalama terminali): açık emirler, emir no ya da parça kodu parçasıyla.
export const emirAraSorgusu = z.object({ metin: z.string().trim().min(2).max(60) });
export const emirSecimiSemasi = z.object({
  id: z.number().int(),
  emirNo: z.string(),
  malzemeId: z.number().int(),
  // Malzeme kaydı yoksa boş.
  malzemeKodu: z.string().nullable(),
  adet: z.number().int(),
  durum: z.string(),
  // Emre sabitlenmiş teknik resim revizyonu (3755); sabitlenmemişse boş.
  cizimRevizyonKodu: z.string().nullable(),
});
export const emirAraCevabi = z.object({ emirler: z.array(emirSecimiSemasi) });

// Seçilebilir operasyonlar. Emirden okununca emrin adımları ve istasyonları; malzemeden okununca yürürlükteki rota (istasyon bilinmez: boş).
export const operasyonSemasi = z.object({
  opNo: z.number().int(),
  ad: z.string(),
  istasyonKodu: z.string().nullable(),
  // Adımın istasyonu markalama tipinde mi; istasyon bilinmiyorsa boş.
  markalama: z.boolean().nullable(),
});
export const operasyonlarCevabi = z.object({ operasyonlar: z.array(operasyonSemasi) });
export const malzemeParametresi = z.object({ malzemeId: id });
// Yer, malzemeye bağlı 3B modelin üstünde işaretlenir. Harf tanımdaki kimliktir (merkezin iç sırası); ekranda gösterilmez (2138-2).
export const MODEL_BICIMLERI = ['step', 'iges', 'stl', 'glb', 'gltf'] as const;
export const markalamaModelleriCevabi = z.object({
  modeller: z.array(z.object({
    belgeId: id, belgeAdi: z.string(), revizyonId: id, harf: z.string(), revKodu: z.string().nullable(), durum: z.enum(['taslak', 'yayinda']), bicim: z.enum(MODEL_BICIMLERI),
  })),
  // Kişiye taslak kapalıysa tanımdaki modelin listede olmaması onun kalktığını göstermez.
  taslakGorur: z.boolean(),
});
export const modelDosyasiParametresi = z.object({ malzemeId: id, belgeId: id, revizyonId: id });
// 4072: yürürlükteki rotalarda markalama istasyonuna giden operasyonlar ve tanım durumu. Tanımlar emrin ve revizyonun
// özelinde de olabilir; burada yalnız sayısı ve en son yazılanın kimliği verilir.
export const istasyonOperasyonuSemasi = z.object({
  malzemeId: z.number().int(),
  malzemeKodu: z.string().nullable(),
  opNo: z.number().int(),
  ad: z.string(),
  istasyonKodu: z.string().nullable(),
  tanimSayisi: z.number().int(),
  tanimId: z.number().int().nullable(),
});
export const istasyonOperasyonlariCevabi = z.object({ operasyonlar: z.array(istasyonOperasyonuSemasi) });


// İşin tanımı: emir ve operasyon için geçerli tanım. Sıra: bu emre özel, emrin teknik resim revizyonuna ait, revizyonsuz genel.
// Başka revizyonun tanımı kullanılmaz. Bulunamazsa neden döner; terminal seri vermez ve nedeni yazar.
export const IS_TANIMI_DURUMLARI = ['bulundu', 'tanim-yok', 'revizyon-tanimi-yok'] as const;
export const isTanimiSorgusu = z.object({ opNo: z.coerce.number<number>().int().positive().max(2147483647) });
export const isTanimiCevabi = z.object({
  durum: z.enum(IS_TANIMI_DURUMLARI),
  tanim: tanimSemasi.nullable(),
  emir: emirSecimiSemasi,
});

const yenidenYazimNedeni = metin(100);
export const markalaGovdesi = z.object({
  tanimId: id,
  uretimEmriId: id,
  istasyonId: id.nullable().prefault(null),
  // 'hatali': numara yanar, birim hurdaya düşer.
  sonuc: z.enum(['iyi', 'hatali']),
  // Yalnız hatalıda ve orada zorunlu: parça emrin hurdasına bu nedenle yazılır.
  hurdaNedeniId: id.nullable().prefault(null),
  // Okutulmuş malzeme kartı varsa hurda onun lotuna yazılır; yoksa lotu sayımın kendi kuralı seçer.
  refakatPartisiId: id.nullable().prefault(null),
  // Emrin adedi ya da gelen parça aşılıyorsa sunucu 409 ile sorar; gerekçeyle yeniden gönderilen istek geçer.
  asimGerekcesi: metin(150).nullable().prefault(null),
  // Hatalı yazılan parça aynı numarayla yeniden yazıldı. seriNo: parçadaki numara; sıradaki numara bu değilse verilmez.
  yenidenYazim: z.object({ neden: yenidenYazimNedeni, seriNo: metin(80) }).nullable().prefault(null),
});
// Numarası daha önce verilmiş parça için; numara vermez, sayıma dokunmaz.
export const yenidenYazildiGovdesi = z.object({ neden: yenidenYazimNedeni, ...beklenenSurum });

// Operasyonun seri durumu. giren: önceki adımın sağlamı, ilk adımda emirden giren. onayBekleyen: önceki adımda ilk parça kararı bekleyen.
// verilen: bu operasyonda numara verilmiş bütün birimler; iyi: hurda dışındakiler. kalan eksiyse o kadar fazla verilmiştir.
export const seriSiniriSemasi = z.object({
  emirAdedi: z.number().int(), giren: z.number().int().nullable(), ilkAdim: z.boolean(), onayBekleyen: z.number().int(),
  verilen: z.number().int(), iyi: z.number().int(), kalan: z.number().int(),
});
// 409 cevabının ayrıntısı.
export const seriAsimiAyrintisi = z.object({ seriAsimi: seriSiniriSemasi });

export const dogrulaGovdesi = z.object({ tanimId: id, seriNo: metin(80) });

// Hurda buradan girilmez: emrin hurdasıyla birlikte kendi ucundan yazılır.
export const durumGovdesi = z.object({
  komut: z.enum(['red', 'rework', 'kabul']),
  aciklama: metin(300).nullable().prefault(null),
  ...beklenenSurum,
});

const adetSayisi = z.number().int().nonnegative().max(2147483647);
const gorulenSayilar = z.strictObject({ saglam: adetSayisi.nullable(), hurda: adetSayisi.nullable() });
const engelSemasi = z.strictObject({ isEmriId: id, metin: z.string() });
// saglam: parça o operasyonda sağlam sayılmıştı (sağlam 1 azalır, hurda 1 artar). sayilmadi: yalnız hurda artar.
export const HURDA_YAZMA_YOLLARI = ['saglam', 'sayilmadi'] as const;
export const hurdaKontrolGovdesi = z.strictObject({ yol: z.enum(HURDA_YAZMA_YOLLARI), isEmriId: id, operatorId: id, hurdaNedeniId: id });
export const birimHurdaGovdesi = z.strictObject({
  hurdaNedeniId: id,
  aciklama: metin(300).nullable().prefault(null),
  hurda: z.discriminatedUnion('yol', [
    // gorulen, lotlar, onaylanan: kontrol penceresinde görülenler; kayıtta farklıysa 409, hiçbir şey yazılmaz.
    z.strictObject({
      yol: z.enum(HURDA_YAZMA_YOLLARI), isEmriId: id, operatorId: id, gorulen: gorulenSayilar, lotlar: z.array(z.string()).max(10), onaylanan: z.array(engelSemasi).max(1000),
    }),
    // Hurda sayımı zaten yazılmış: birim operasyonun seriye bağlanmamış hurdasına bağlanır.
    z.strictObject({ yol: z.literal('yazildi'), isEmriId: id }),
    // Aynı parçanın başka markalama operasyonundaki numarası hurda: ikisi tek hurdadır.
    z.strictObject({ yol: z.literal('oteki'), birimId: id }),
    // Emre yazılamıyor; açıklama zorunlu.
    z.strictObject({ yol: z.literal('yalniz-seri') }),
  ]),
  ...beklenenSurum,
});

export const birimSemasi = z.object({
  id: z.number().int(),
  seriNo: z.string(),
  tanimId: z.number().int(),
  malzemeId: z.number().int(),
  uretimEmriId: z.number().int(),
  istasyonId: z.number().int().nullable(),
  durum: z.enum(BIRIM_DURUMLARI),
  dogrulamaZamani: zamanSemasi.nullable(),
  surum: surumSemasi,
  zaman: zamanSemasi,
});

export const olaySemasi = z.object({
  id: z.number().int(),
  olay: z.enum(BIRIM_OLAYLARI),
  hurdaNedeniId: z.number().int().nullable(),
  // Okunur ad; neden ya da kişi kaydı silinmişse boş.
  hurdaNedeni: z.string().nullable(),
  aciklama: z.string().nullable(),
  kisiId: z.number().int(),
  kisiAd: z.string().nullable(),
  zaman: zamanSemasi,
});

// Emir no okunur ad içindir; emir silinmişse boş. hurda: hurdanın emirdeki yeri; hurda değilse ya da eski kayıtta boş.
export const birimAyrintisiCevabi = birimSemasi.extend({
  emirNo: z.string().nullable(), olaylar: z.array(olaySemasi),
  hurda: z.object({ opNo: z.number().int().nullable(), ayniSeriNo: z.string().nullable(), yazilmamaNedeni: z.enum(HURDA_YAZILMAMA_NEDENLERI).nullable() }).nullable(),
});

export const hurdaSecenekleriCevabi = z.strictObject({
  operasyonlar: z.array(z.strictObject({
    isEmriId: id, opNo: z.number().int(), ad: z.string(), saglam: adetSayisi.nullable(), hurda: adetSayisi.nullable(),
    // Buraya hurda yazılamıyorsa nedeni; yine de yazılmış hurdaya bağlanabilir.
    kilit: z.string().nullable(),
    bagsizHurda: adetSayisi,
    // Sayılardan kesin çıkıyorsa; yoksa kişi seçer.
    onSecim: z.enum(HURDA_YAZMA_YOLLARI).nullable(),
    operatorId: id.nullable(),
  })),
  // Markalama operasyonu; emirde yoksa ya da seçilemiyorsa boş.
  secili: id.nullable(),
  otekiler: z.array(z.strictObject({ birimId: id, seriNo: z.string(), opNo: z.number().int() })),
  yalnizSeri: z.enum(HURDA_YAZILMAMA_NEDENLERI).nullable(),
  sevkEdilen: z.string().nullable(),
  kisiler: z.array(z.strictObject({ id, ad: z.string() })),
});
export const hurdaKontrolCevabi = z.strictObject({
  // Emre yazılamıyorsa nedeni; yalnizSeri doluysa hiçbir operasyona yazılamıyordur.
  ret: z.string().nullable(),
  yalnizSeri: z.enum(HURDA_YAZILMAMA_NEDENLERI).nullable(),
  gorulen: gorulenSayilar,
  lotlar: z.array(z.string()),
  engeller: z.array(engelSemasi),
  uyarilar: z.array(z.string()),
  yenidenAcilir: z.boolean(),
  stok: z.array(z.strictObject({ malzeme: z.string(), birim: z.string(), fark: z.string() })),
});
export const birimHurdaCevabi = birimSemasi.extend({ uyarilar: z.array(z.string()) });
export type HurdaYazilmamaNedeni = (typeof HURDA_YAZILMAMA_NEDENLERI)[number];
export type HurdaYazmaYolu = (typeof HURDA_YAZMA_YOLLARI)[number];
export type HurdaKontrolGirdisi = z.output<typeof hurdaKontrolGovdesi>;
export type BirimHurdaGovdesi = z.output<typeof birimHurdaGovdesi>;
export type HurdaSecenekleriCevabi = z.output<typeof hurdaSecenekleriCevabi>;
export type HurdaKontrolCevabi = z.output<typeof hurdaKontrolCevabi>;
export type BirimHurdaCevabi = z.output<typeof birimHurdaCevabi>;

// uyari: hurda sayımının uyarısı (örneğin lotu kendiliğinden seçildi).
// verilen: bu numarayla birlikte emrin bu operasyonunda verilen numara.
export const markalaCevabi = birimSemasi.extend({ uyari: z.string().nullable(), verilen: z.number().int() });
export type MarkalaCevabi = z.output<typeof markalaCevabi>;

// Seri no parçası: numaranın herhangi bir yerinde geçen birimler, tam eşleşen önde.
export const birimSorgusu = z.object({
  seriNo: z.string().trim().min(1).max(80).optional(),
  emirId: id.optional(),
  tanimId: id.optional(),
  durum: z.enum(BIRIM_DURUMLARI).optional(),
});
// Bilinmeyen alan boştur: revizyon emrin sabitlenen teknik resmi, üretim lotu emrin hazırlanan lotudur (birden çoksa hangisi olduğu tutulmaz).
export const birimlerCevabi = z.object({
  birimler: z.array(birimSemasi.extend({
    revizyon: z.string().nullable(), uretimLotlari: z.array(z.string()), markalayan: z.string().nullable(), aciklama: z.string().nullable(),
  })),
});

// Özet bir tanımla sınırlanabilir (istasyon yalnız kendi işini sayar); verilmezse emrin bütün markaları.
export const emirOzetiSorgusu = z.object({ tanimId: id.optional() });

export const emirOzetiCevabi = z.object({
  uretimEmriId: z.number().int(),
  sayilar: z.object({ saglam: z.number().int(), red: z.number().int(), rework: z.number().int(), hurda: z.number().int() }),
  dogrulanan: z.number().int(),
  // Yalnız tanım verilince.
  sinir: seriSiniriSemasi.nullable(),
});
export type SeriSiniri = z.output<typeof seriSiniriSemasi>;

export type Yontem = (typeof YONTEMLER)[number];
export type YaziTipi = (typeof YAZI_TIPLERI)[number];
export type KodTuru = (typeof KOD_TURLERI)[number];
export type SayacKapsami = (typeof SAYAC_KAPSAMLARI)[number];
export type BirimDurumu = (typeof BIRIM_DURUMLARI)[number];
export type BirimOlayi = (typeof BIRIM_OLAYLARI)[number];
export type DurumKomutu = (typeof DURUM_KOMUTLARI)[number];
export type AlanGovdesi = z.output<typeof alanGovdesi>;
export type MarkalamaAlani = z.output<typeof alanSemasi>;
export type MarkalamaTanimi = z.output<typeof tanimSemasi>;
export type TanimEkleGovdesi = z.output<typeof tanimEkleGovdesi>;
export type TanimKaydetGovdesi = z.output<typeof tanimKaydetGovdesi>;
export type TanimAktiflikGovdesi = z.output<typeof tanimAktiflikGovdesi>;
export type TanimlarCevabi = z.output<typeof tanimlarCevabi>;
export type OnizlemeCevabi = z.output<typeof onizlemeCevabi>;
export type TanimEmirleriCevabi = z.output<typeof tanimEmirleriCevabi>;
export type MarkalaGovdesi = z.output<typeof markalaGovdesi>;
export type EmirSecimi = z.output<typeof emirSecimiSemasi>;
export type EmirAraCevabi = z.output<typeof emirAraCevabi>;
export type MarkalamaOperasyonSecimi = z.output<typeof operasyonSemasi>;
export type MarkalamaModelleriCevabi = z.output<typeof markalamaModelleriCevabi>;
export type MarkalamaModeli = MarkalamaModelleriCevabi['modeller'][number];
export type OperasyonlarCevabi = z.output<typeof operasyonlarCevabi>;
export type IstasyonOperasyonu = z.output<typeof istasyonOperasyonuSemasi>;
export type IstasyonOperasyonlariCevabi = z.output<typeof istasyonOperasyonlariCevabi>;
export type IsTanimiDurumu = (typeof IS_TANIMI_DURUMLARI)[number];
export type IsTanimiCevabi = z.output<typeof isTanimiCevabi>;
export type DogrulaGovdesi = z.output<typeof dogrulaGovdesi>;
export type YenidenYazildiGovdesi = z.output<typeof yenidenYazildiGovdesi>;
export type DurumGovdesi = z.output<typeof durumGovdesi>;
export type MarkalamaBirimi = z.output<typeof birimSemasi>;
// 4527: markalanan malzemeler; satır bir emirde bir markalama tanımıdır. Sevk ve hammadde lotu okuma anında birleşir, yazılmaz.
export const SEVK_SUZGECLERI = ['hepsi', 'edilmedi', 'edildi'] as const;
export const MARKALAMA_DONEMLERI = ['7', '30', '90', 'hepsi'] as const;
export const SEVK_DURUMLARI = ['havuzda', 'planlandi', 'yolda', 'tamamlandi'] as const;
export const markalananMalzemeSorgusu = z.object({
  metin: z.string().trim().min(1).max(80).optional(),
  donem: z.enum(MARKALAMA_DONEMLERI).prefault('30'),
  sevk: z.enum(SEVK_SUZGECLERI).prefault('hepsi'),
  ...listeSorguAlanlari(['emir', 'seri', 'adet']),
});
export const markalananMalzemeSemasi = z.object({
  uretimEmriId: z.number().int(),
  emirNo: z.string().nullable(),
  tanimId: z.number().int(),
  malzemeId: z.number().int(),
  malzemeKod: z.string().nullable(),
  malzemeAd: z.string().nullable(),
  revizyon: z.string().nullable(),
  uretimLotlari: z.array(z.string()),
  ilkSeri: z.string(),
  sonSeri: z.string(),
  // Aralıktan sonraki numara; şablon sonradan değiştiyse boş.
  sonrakiSeri: z.string().nullable(),
  yapanlar: z.array(z.string()),
  aciklamalar: z.array(z.string()),
  // Aynı parçayı iki emir aynı anda markaladıysa (sayaç malzeme başına) aralıkta öteki emrin numaraları da vardır.
  kesintili: z.boolean(),
  sayilar: z.object({ saglam: z.number().int(), red: z.number().int(), rework: z.number().int(), hurda: z.number().int() }),
  ilkZaman: zamanSemasi,
  sonZaman: zamanSemasi,
  lotlar: z.array(z.object({ lotNo: z.string().nullable(), malzemeKod: z.string().nullable(), tedarikciPartiNo: z.string().nullable(), dokumNo: z.string().nullable(), miktar: z.string() })),
  sevkler: z.array(z.object({
    // Araç planı olmadan depodan çıkan ürünün işi yoktur (null); bizimArac: bizim araçla gitti (5416).
    isId: z.number().int().nullable(), kalemId: z.number().int(), tarih: z.string(), durum: z.enum(SEVK_DURUMLARI), adet: z.string().nullable(),
    // Yalnız sevkiyat.oku taşıyana dolu; taşımayana null.
    firmaAdi: z.string().nullable(), bizimArac: z.boolean().optional(),
  })),
});
export const markalananMalzemelerCevabi = listeCevapSemasi(markalananMalzemeSemasi);
export type MarkalananMalzemeSorgusu = z.input<typeof markalananMalzemeSorgusu>;
export type MarkalananMalzemeSorgusuCikti = z.output<typeof markalananMalzemeSorgusu>;
export type MarkalananMalzeme = z.output<typeof markalananMalzemeSemasi>;
export type MarkalananMalzemelerCevabi = z.output<typeof markalananMalzemelerCevabi>;

export type BirimOlayKaydi = z.output<typeof olaySemasi>;
export type BirimAyrintisi = z.output<typeof birimAyrintisiCevabi>;
export type BirimlerCevabi = z.output<typeof birimlerCevabi>;
export type EmirOzetiCevabi = z.output<typeof emirOzetiCevabi>;
