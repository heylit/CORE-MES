import { z } from 'zod';
import { DONUS_KONTROLLERI, FASON_KONTROLLERI, FASON_TURLERI, KONTROL_BEKLEME_EN_COK_GUN } from '../fason-kontrol.ts';
import { muayeneTanimiSemasi } from './muayene-tanimi.ts';
import { ondalikMetinSemasi } from '../ondalik.ts';
import { TOPLU_EN_COK_SATIR } from '../toplu.ts';
import { tarihSemasi } from '../zaman.ts';
import { yururlukUyarisi } from './degisiklik-yonetimi.ts';
import { OPERASYON_GRUP_KODLARI } from './istasyonlar.ts';
import { ELLE_SECILEN_TURLER, EMIR_TURLERI } from './uretim-emirleri.ts';
import { HAM_STOK_NEDENLERI, hamStokOnerisi } from './geometri.ts';
import { TALIMAT_ASAMALARI, VARSAYILAN_TALIMAT_ASAMASI } from './talimat-asamasi.ts';

export { TALIMAT_ASAMALARI, VARSAYILAN_TALIMAT_ASAMASI, type TalimatAsamasi } from './talimat-asamasi.ts';

export const REVIZYON_DURUMLARI = ['taslak', 'onay_bekliyor', 'onayli', 'yururlukte', 'iptal'] as const;
export const BAGIMLILIKLAR = ['bagimsiz', 'bekleyen', 'akisli'] as const;
export const MAKINE_KULLANIMLARI = ['tek', 'paralel'] as const;
export const REVIZYON_KOMUTLARI = ['kaydet', 'onaya-gonder', 'iptal', 'geri-gonder', 'onayla', 'yururluge-al', 'kopyala'] as const;
export const TASLAK_KAYNAKLARI = ['revizyon', 'standart', 'bos'] as const;
// İlk parça onayı adım başına (744 a): Arkon'un ilk parça kapısı ve paket kuralının varsayılanı bu seçimdir.
export const ILK_PARCA_SECIMLERI = ['yok', 'her_kurulum'] as const;
export type IlkParcaSecimi = (typeof ILK_PARCA_SECIMLERI)[number];

// Gövde sınırları: "kaydet" bütün taslağı taşır ve denetim kaydına yazılır; dizi üst sınırları gövdeyi sınırlar.
export const AZAMI_ADIM = 60;
export const AZAMI_BILESEN = 30;
export const AZAMI_YAN_URUN = 10;
export const AZAMI_ADAY = 10;
export const AZAMI_EKIPMAN = 20;
export const AZAMI_TALIMAT = 4000;
// Ağaç açılırken derinlik sınırı: döngü onayda reddedilir, bu sınır yalnız bozuk veriye karşı korumadır.
export const AZAMI_AGAC_DERINLIGI = 12;

const TAM_SAYI_UST = 2147483647;
const KIMLIK = z.number().int().positive().max(TAM_SAYI_UST);
const DUGUM_YOLU = z.string().regex(/^0(\.[1-9][0-9]*)*$/, 'Düğüm yolu 0, 0.1, 0.1.2 biçiminde olmalı.').max(40);
// Malzeme kimliği bigint'tir; JavaScript sayısı 2^53'e kadar tamdır.
const MALZEME_KIMLIGI = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const yolKimligi = z.coerce.number<number>().pipe(KIMLIK);
const yolMalzemeKimligi = z.coerce.number<number>().pipe(MALZEME_KIMLIGI);
const zaman = z.string();
const metin = (azami: number, bosIleti: string) => z.string().trim().min(1, bosIleti).max(azami);
// Ölçüler sayı olarak gelir; sütunun hassasiyetinden fazlası sunucuda yuvarlanır.
const sure = (azami: number) => z.number().nonnegative('Süre eksi olamaz.').max(azami);
// Çevrim (birim süre) işlem ve değişim olarak ayrılabilir; gelmeyen alan boş sayılır (ayrımı bilmeyen çağıran bozulmaz).
// İkisi gelirse birim süre sunucuda işlem + değişimdir.
const sureAyrimiGirdisi = {
  islemSuresiDk: z.number().positive('İşlem süresi sıfırdan büyük olmalı.').max(99_999).nullish(),
  degisimSuresiDk: sure(99_999).nullish(),
};

export const revizyonDurumu = z.enum(REVIZYON_DURUMLARI);
export const bagimlilik = z.enum(BAGIMLILIKLAR);
// Çok dallı rota (1248 a): dal tek büyük harftir (A-Z); boş dal ana hattır.
export const dalAdi = z.string().regex(/^[A-Z]$/, 'Dal A ile Z arasında tek harf olmalı.');
export const oncul = z.object({ opNo: z.number().int(), tur: z.enum(['bekleyen', 'akisli']), devirAdedi: z.number().int().nullable() });
export const makineKullanimi = z.enum(MAKINE_KULLANIMLARI);
export const revizyonKomutu = z.enum(REVIZYON_KOMUTLARI);

export const urunParametresi = z.object({ urunId: yolMalzemeKimligi });
export const revizyonParametresi = z.object({ id: yolKimligi });
export const talimatParametresi = z.object({ urunId: yolMalzemeKimligi, opNo: z.coerce.number<number>().pipe(KIMLIK) });
// OP numarası her revizyonda sıradan dizilir (3252 b): revizyon verilirse numara o revizyonun adımıdır, verilmezse ekrandaki (yürürlükteki) rotanın.
export const talimatRevizyonSorgusu = z.object({ revizyonId: z.coerce.number<number>().pipe(KIMLIK).optional() });
const REVIZYON_SECIMI = { revizyonId: KIMLIK.optional() };
export const agacSorgusu = z.object({ miktar: z.coerce.number<number>().positive().max(1_000_000).prefault(1) });
// Ayrıntıda adım miktarları ve süreler bu ürün miktarı için hesaplanır (baz miktar 1).
export const ayrintiSorgusu = agacSorgusu;

/* ---------------- gövdeler ---------------- */

export const taslakAcGovdesi = z.object({
  kaynak: z.discriminatedUnion('tur', [
    z.object({ tur: z.literal('revizyon'), revizyonId: KIMLIK }),
    z.object({ tur: z.literal('standart') }),
    z.object({ tur: z.literal('bos') }),
    // Malzeme kartında girilen operasyonlardan; yalnız rotası olmayan üründe (#688).
    z.object({ tur: z.literal('kart') }),
    // Seçilen rota şablonundan (#698); "standart" varsayılan şablondur.
    z.object({ tur: z.literal('sablon'), sablonId: KIMLIK }),
  ]),
  // Taslağın açılacağı rota (3247 a); verilmezse ürünün Standart rotası.
  rotaId: KIMLIK.optional(),
});

// Operasyonu yapan kaynak: bir makine, bir kişi ya da bir istasyon (makineyi planlayıcı seçer; Reçete ve Rota, #1184). Boş kaynak "henüz atanmadı" demektir.
export const KAYNAK_TURLERI = ['makine', 'kisi', 'istasyon'] as const;
export const kaynakGirdisi = z.object({ tur: z.enum(KAYNAK_TURLERI), id: KIMLIK });
// Adımın kaynağı ayrıca fason firma olabilir (finansın fason işaretli firması; kimlik firma kimliğidir). Aday kaynak fason olmaz (FS2 a).
export const ADIM_KAYNAK_TURLERI = ['makine', 'kisi', 'istasyon', 'fason'] as const;
// 2681 (2682 a): fason adımın firması sonra seçilebilir; { tur: 'fason', id: null } "dış üretim, firma seçilmedi" demektir. Öteki türlerde id zorunlu.
export const firmasizFason = z.object({ tur: z.literal('fason'), id: z.null() }).strict();
export const adimKaynakGirdisi = z.union([z.object({ tur: z.enum(ADIM_KAYNAK_TURLERI), id: KIMLIK }), firmasizFason]);
export const AZAMI_TERMIN_GUN = 365;

export const adayGirdisi = z.object({
  kaynak: kaynakGirdisi,
  ayarSuresiDk: sure(99_999).nullable(),
  birimSureDk: z.number().positive('Birim süre sıfırdan büyük olmalı.').max(99_999).nullable(),
  ...sureAyrimiGirdisi,
});

export const bilesenGirdisi = z.object({
  malzemeId: MALZEME_KIMLIGI,
  miktar: z.number().positive('Miktar sıfırdan büyük olmalı.').max(1_000_000),
  fireYuzde: z.number().min(0).max(100),
});

export const yanUrunGirdisi = z.object({
  malzemeId: MALZEME_KIMLIGI,
  miktar: z.number().positive('Miktar sıfırdan büyük olmalı.').max(1_000_000),
});

// Adım ekipmanı (2893-4 a): aparat bir malzeme kartıdır (adet ve yer Stok'ta), ölçü aleti kalibrasyondaki alet türüdür.
export const EKIPMAN_TURLERI = ['aparat', 'olcu_aleti', 'takim'] as const;
const ekipmanAciklamasi = z.string().trim().max(200, 'Açıklama en çok 200 karakter.').nullable().transform((x) => (x === '' ? null : x));
// 3199 (A): aparat ve özel takım planın ikincil kaynağıdır; adım kaç adet ve hangi aşamada (ayar ve işleme ya da yalnız işleme) istediğini
// söyler. Ölçü aleti plana girmez (V5): alanları yoktur.
export const EKIPMAN_ASAMALARI = ['ayar_isleme', 'isleme'] as const;
export const EKIPMAN_ADET_TAVANI = 100;
export const ekipmanGirdisi = z.discriminatedUnion('tur', [
  z.object({
    tur: z.literal('aparat'), malzemeId: MALZEME_KIMLIGI, aciklama: ekipmanAciklamasi,
    adet: z.number().int().min(1, 'Adet en az 1.').max(EKIPMAN_ADET_TAVANI).default(1), asama: z.enum(EKIPMAN_ASAMALARI).default('ayar_isleme'),
  }),
  // 3652: takım kartı aparatla aynı alanları taşır (kart, adet, ne zaman); planda özel takım kapasite satırıyla eşleşir.
  z.object({
    tur: z.literal('takim'), malzemeId: MALZEME_KIMLIGI, aciklama: ekipmanAciklamasi,
    adet: z.number().int().min(1, 'Adet en az 1.').max(EKIPMAN_ADET_TAVANI).default(1), asama: z.enum(EKIPMAN_ASAMALARI).default('ayar_isleme'),
  }),
  z.object({ tur: z.literal('olcu_aleti'), aletTuruId: KIMLIK, aciklama: ekipmanAciklamasi }),
]);

// OP numarasını sunucu verir: yeni adım null gelir; dolu gelen numara taslakta zaten olan adımındır.
export const adimGirdisi = z.object({
  opNo: KIMLIK.nullable(),
  operasyonTipiId: KIMLIK,
  ad: metin(80, 'Adım adı zorunlu.'),
  kaynak: adimKaynakGirdisi.nullable(),
  ayarSuresiDk: sure(99_999).nullable(),
  birimSureDk: z.number().positive('Birim süre sıfırdan büyük olmalı.').max(99_999).nullable(),
  ...sureAyrimiGirdisi,
  // Fason adımda süre yerine takvim günü (FS4 a); öteki adımda boş. Gelmeyen alan boş sayılır (fasonu bilmeyen çağıran bozulmaz).
  terminGun: z.number().int().min(1, 'Termin en az 1 gün.').max(AZAMI_TERMIN_GUN, `Termin en çok ${AZAMI_TERMIN_GUN} gün.`).nullish(),
  bagimlilik,
  devirAdedi: z.number().int().positive('Devir adedi sıfırdan büyük olmalı.').max(TAM_SAYI_UST).nullable(),
  firePayiYuzde: z.number().min(0).max(95, 'Fire payı en çok %95 olabilir.'),
  makineKullanimi,
  enKucukParca: z.number().int().positive().max(TAM_SAYI_UST).nullable(),
  yenidenAyar: z.boolean(),
  // Gelmeyen seçim (alanı bilmeyen eski görünüm) adımın kayıtlı seçimini korur; yeni adımda "her kurulumda".
  ilkParca: z.enum(ILK_PARCA_SECIMLERI).optional(),
  // 3708: fason adımın kontrolü; gelmeyen alan adımın kayıtlı seçimini korur (yeni adımda GKK). Muayene süresi yalnız kaynağında muayenede (saat).
  kontrolTuru: z.enum(FASON_KONTROLLERI).optional(),
  muayeneSuresiSaat: z.number().positive('Muayene süresi sıfırdan büyük olmalı.').max(999).nullable().optional(),
  // 4298: fason sonrası kontrol dış adımı (GKK ya da kaynağında muayene tipi; kaynaksız, süresiz, günlü). Gelmeyen alan kayıtlı seçimi korur.
  kontrolDisi: z.boolean().optional(),
  // 4360: fason türü (dış üretim ya da dış muayene); yalnız fasonda saklanır. Gelmeyen alan kayıtlı seçimi korur; boş = dış üretim.
  fasonTuru: z.enum(FASON_TURLERI).nullable().optional(),
  // 4477: fasonda dönüşte kontrol (boş = GKK) ve kontrol beklemesi (gün). Yalnız fasonda saklanır; gelmeyen alan kayıtlı değeri korur.
  donusKontrolu: z.enum(DONUS_KONTROLLERI).nullable().optional(),
  kontrolBeklemeGun: z.number().int().min(1, 'Kontrol beklemesi en az 1 gün.').max(KONTROL_BEKLEME_EN_COK_GUN, 'Kontrol beklemesi en çok 60 gün.').nullable().optional(),
  // 5526: kaynağında muayene tanımı; gelmeyen alan kayıtlı tanımı korur, null siler.
  muayene: muayeneTanimiSemasi.nullable().optional(),
  // 4366 a: adım bittikten sonra ardılın beklediği, adetten bağımsız süre (dk). Boş: bekleme yok; gelmeyen alan kayıtlı değeri korur.
  beklemeDk: z.number().positive('Bekleme süresi sıfırdan büyük olmalı.').max(99_999, 'Bekleme en çok 99.999 dk olabilir.').nullable().optional(),
  // Gelmeyen dal ve birleşen (alanı bilmeyen eski görünüm) adımın kayıtlı değerini korur; yeni adımda ana hat, birleştirme yok.
  dal: dalAdi.nullable().optional(),
  birlesen: z.array(dalAdi).max(26).optional(),
  // Dal çarpanı (1257 a): bir mamul için bu dal adımında kaç adet işlenir; boş ya da 1 aynıdır. Gelmeyen alan kayıtlı değeri korur.
  adetCarpani: z.number().int().min(1, 'Adet çarpanı en az 1.').max(1000, 'Adet çarpanı en çok 1000.').nullable().optional(),
  // Tezgâhın bir çevrimde işlediği parça (3814 a); birim süre parça başı kalır. Gelmeyen alan kayıtlı değeri korur, yeni adımda 1.
  cevrimdeParca: z.number().int('Çevrimde parça tam sayı olmalı.').min(1, 'Çevrimde parça en az 1.').max(1000, 'Çevrimde parça en çok 1000.').optional(),
  // 4248 R: varsayılan giriş ve çıkış yeri (stok konumu; boş = istasyonun yeri). Gelmeyen alan kayıtlı değeri korur. Kabul, karantina, fason ve
  // yolda konumu seçilemez (sunucu denetler).
  girisKonumId: KIMLIK.nullable().optional(),
  cikisKonumId: KIMLIK.nullable().optional(),
  // Hazırlık bölümü (1310 a): ayarSuresiDk = hazırlık + ayar olarak sunucuda hesaplanır. Gelmeyen bölüm (eski görünüm) yalnız toplamı yollar;
  // ayar kapalıyken gelen ayar süresi yok sayılır.
  hazirlikDk: sure(99_999).nullable().optional(),
  ayar: z.boolean().optional(),
  ayarDk: sure(99_999).nullable().optional(),
  adaylar: z.array(adayGirdisi).max(AZAMI_ADAY),
  bilesenler: z.array(bilesenGirdisi).max(AZAMI_BILESEN),
  yanUrunler: z.array(yanUrunGirdisi).max(AZAMI_YAN_URUN),
  // Gelmeyen liste (alanı bilmeyen eski görünüm) adımın kayıtlı ekipmanını korur; boş liste kaldırır.
  ekipman: z.array(ekipmanGirdisi).max(AZAMI_EKIPMAN).optional(),
  // 3320 a: ara adımın çıktı kartı (yarı mamul ya da mamul); null statülü ara hâldir. Gelmeyen alan kayıtlı seçimi korur.
  ciktiMalzemeId: KIMLIK.nullable().optional(),
});

// Revizyon notu (rota_revizyonu.aciklama kısıtıyla aynı).
export const AZAMI_REVIZYON_NOTU = 300;
export const kaydetGovdesi = z.object({
  surum: KIMLIK,
  aciklama: z.string().trim().max(AZAMI_REVIZYON_NOTU).nullable(),
  // sartnameKaynagi: başka rotadan alınan yeni adımın kaynağı; adımın şartnameleri rotayla aynı işlemde oradan gelir. Kayıtlı adımda (opNo
  // dolu) okunmaz: adımın şartnamesi kullanıcının bıraktığı gibi kalır. operasyonId adımın değişmeyen kimliğidir: kaynak taslağa araya adım
  // girince OP numarası kayar, verilen numara başka adımı gösterirdi.
  adimlar: z.array(adimGirdisi.extend({ sartnameKaynagi: z.object({ revizyonId: KIMLIK, opNo: KIMLIK, operasyonId: KIMLIK.optional() }).optional() })).max(AZAMI_ADIM),
});

export const surumGovdesi = z.object({ surum: KIMLIK });
// emirsizOnay (4952): kişi "değişiklik emrinde yok" sorusunu gördü ve sürdürdü; ayar Uyarır değilse etkisizdir.
const emirsizOnay = z.boolean().optional();
export const yururlugeAlGovdesi = z.object({ surum: KIMLIK, emirsizOnay });
export const onaylaGovdesi = z.object({ surum: KIMLIK, yururlugeAl: z.boolean(), emirsizOnay });
// ROT-3 a: geri gönderen neyin düzeltileceğini yazar; nedensiz geri gönderme yoktur (plan senaryosunun geri göndermesiyle aynı alan).
export const AZAMI_GERI_GONDERME_NEDENI = 500;
export const geriGonderGovdesi = z.object({ surum: KIMLIK, neden: metin(AZAMI_GERI_GONDERME_NEDENI, 'Geri gönderme nedenini yaz.') });
export const kopyalaGovdesi = z.object({ hedefUrunId: MALZEME_KIMLIGI });
// Yeni kartta seçilen ürünün yürürlükteki rotası (#500): kart kullanımdaysa hemen, değilse kart onaylanınca taslak olarak açılır.
export const kopyaIsteGovdesi = z.object({ kaynakUrunId: MALZEME_KIMLIGI });
// okunanSurum: yazarın gördüğü son talimat sürümü (hiç yoksa null); arada başkası yazdıysa reddedilir.
export const talimatYazGovdesi = z.object({ opNo: KIMLIK, ...REVIZYON_SECIMI, metin: metin(AZAMI_TALIMAT, 'Talimat metni zorunlu.'), okunanSurum: KIMLIK.nullable() });

// Rota şablonu (#698): ad tekil, adımlar sırasıyla; kaydette sürüm denetlenir.
export const AZAMI_SABLON_ADI = 120;
export const sablonParametresi = z.object({ id: yolKimligi });
export const AZAMI_SABLON_ACIKLAMASI = 500;
export const AZAMI_ONERI_SOZCUGU = 20;
// Şablon adımının kendi değerleri (5089): boş alan rota açılırken operasyon kataloğundan gelir. Makine varsa istasyon makineninkidir.
const SABLON_DEGERI = {
  istasyonId: KIMLIK.nullable(), makineId: KIMLIK.nullable(), fason: z.boolean(), fasonFirmaId: KIMLIK.nullable(),
  terminGun: z.number().int().min(1, 'Termin en az 1 gün.').max(AZAMI_TERMIN_GUN, `Termin en çok ${AZAMI_TERMIN_GUN} gün.`).nullable(),
  hazirlikDk: sure(99_999).nullable(), ayarDk: sure(99_999).nullable(),
  // Saklanan basamağa yuvarlanınca sıfıra düşen süre alınmaz.
  islemSuresiDk: z.number().min(0.0001, 'İşlem süresi sıfırdan büyük olmalı.').max(99_999).nullable(),
  degisimSuresiDk: sure(99_999).nullable(),
  beklemeDk: z.number().min(0.0001, 'Bekleme süresi sıfırdan büyük olmalı.').max(99_999, 'Bekleme en çok 99.999 dk olabilir.').nullable(),
  bagimlilik: bagimlilik.nullable(),
  devirAdedi: z.number().int().positive('Devir adedi sıfırdan büyük olmalı.').max(TAM_SAYI_UST).nullable(),
  firePayiYuzde: z.number().min(0).max(95, 'Fire payı en çok %95 olabilir.').nullable(),
  cevrimdeParca: z.number().int('Çevrimde parça tam sayı olmalı.').min(1, 'Çevrimde parça en az 1.').max(1000, 'Çevrimde parça en çok 1000.').nullable(),
};
export const sablonAdimDegeri = z.object(SABLON_DEGERI);
export const sablonYazGovdesi = z.object({
  ad: metin(AZAMI_SABLON_ADI, 'Şablon adı zorunlu.'),
  // 3273 a: verilmezse kayıtlı değer korunur (eklemede boş).
  aciklama: z.string().trim().max(AZAMI_SABLON_ACIKLAMASI).transform((x) => (x === '' ? null : x)).nullable().optional(),
  // Ürün adında bu sözcüklerden biri geçerse şablon önerilir; büyük-küçük harf ve Türkçe harf farkı karşılaştırmada gözetilmez.
  oneriSozcukleri: z.array(metin(40, 'Öneri sözcüğü boş olamaz.')).max(AZAMI_ONERI_SOZCUGU).optional(),
  // Adımsız şablondan açılan taslak onaya gidemez (ROT-4): şablon en az bir adım taşır.
  adimlar: z.array(z.object({
    operasyonTipiId: KIMLIK, ad: metin(200, 'Adım adı zorunlu.'),
    // Adımın okunan sürümdeki sırası: kayıtlı değer sırayla değil bununla eşleşir. Yeni adım null gönderir.
    oncekiSira: KIMLIK.nullable().optional(),
    // Gelmeyen değer kayıtlıyı korur, null siler.
    deger: sablonAdimDegeri.nullable().optional(),
  })).min(1, 'Şablonda en az bir adım olmalı.').max(AZAMI_ADIM),
});
export const sablonKaydetGovdesi = sablonYazGovdesi.extend({ surum: KIMLIK });
// Kullanımdan kaldırma ve geri alma (3273 a): kullanılmış şablon silinmez, kullanımdan kalkar.
export const sablonDurumGovdesi = z.object({ aktif: z.boolean(), surum: KIMLIK });

/* ---------------- cevaplar ---------------- */

const adliKayit = z.object({ id: KIMLIK, ad: z.string().nullable() });
const istasyonOzeti = z.object({ id: KIMLIK, kod: z.string(), ad: z.string(), aktif: z.boolean() });
// Kaynağın görünen hâli: makinede kod ve ad, kişide ad; ikisinde de bağlı olduğu istasyon (yoksa null). İstasyon kaynağında istasyon kendisidir.
export const kaynakOzeti = z.object({
  tur: z.enum(KAYNAK_TURLERI), id: KIMLIK, kod: z.string().nullable(), ad: z.string(), aktif: z.boolean(), istasyon: istasyonOzeti.nullable(),
});
export const urunOzeti = z.object({
  id: MALZEME_KIMLIGI,
  stokKodu: z.string().nullable(),
  ad: z.string(),
  tur: z.string(),
  // Kartın birimi malzemelerin özetinden; kartta birim yoksa null.
  stokBirimi: z.string().nullable(),
  onayDurumu: z.string(),
});
// Fason firmada kod ve ad firmanın, aktif "kullanımda ve fason işaretli" demektir; istasyon yoktur.
export const adimKaynakOzeti = kaynakOzeti.extend({ tur: z.enum(ADIM_KAYNAK_TURLERI) });
// Adımın kaynağı: seçilmiş kaynağın özeti ya da firmasız fason (2681, Mimar K1: ad ve etiket uydurulmaz, ekran yazar).
export const adimKaynagiCevabi = z.union([adimKaynakOzeti, firmasizFason]);
const revizyonBaglantisi = z.object({ id: KIMLIK, harf: z.string() });

export const revizyonOzeti = z.object({
  id: KIMLIK,
  // Revizyonun rotası (3247 a); ürünün her rotasının kendi revizyonları ve kendi yürürlükteki revizyonu vardır.
  rotaId: KIMLIK,
  harf: z.string(),
  durum: revizyonDurumu,
  surum: KIMLIK,
  aciklama: z.string().nullable(),
  acilma: zaman,
  onaylama: zaman.nullable(),
  yururlugeAlma: zaman.nullable(),
});

// Akış sunucuda hesaplanır: ekran yalnız gösterir.
const akisSemasi = z.object({
  // Bu adımın başlamadan beklediği ve çıktısını tükettiği önceki adımlar (OP no).
  tuketir: z.array(z.number().int()),
  cikti: z.discriminatedUnion('tur', [
    z.object({ tur: z.literal('ara-hal'), opNo: z.number().int() }),
    // 3320 a: ara adımın çıktısı seçilen yarı mamul ya da mamul kartıdır.
    z.object({ tur: z.literal('kart'), malzemeId: z.number().int() }),
    z.object({ tur: z.literal('urun') }),
  ]),
});

export const adimSemasi = z.object({
  id: KIMLIK,
  opNo: z.number().int(),
  sira: z.number().int(),
  operasyonTipi: z.object({ id: KIMLIK, kod: z.string(), ad: z.string(), kisaltma: z.string(), aktif: z.boolean() }),
  ad: z.string(),
  kaynak: adimKaynagiCevabi.nullable(),
  ayarSuresiDk: ondalikMetinSemasi.nullable(),
  birimSureDk: ondalikMetinSemasi.nullable(),
  // Teorik çevrimin ayrımı: ayrılmamış adımda işlem birim süredir, değişim boştur. Oran (%) değişim / işlem; değişim yoksa null.
  islemSuresiDk: ondalikMetinSemasi.nullable(),
  degisimSuresiDk: ondalikMetinSemasi.nullable(),
  degisimOraniYuzde: ondalikMetinSemasi.nullable(),
  terminGun: z.number().int().nullable(),
  bagimlilik,
  devirAdedi: z.number().int().nullable(),
  firePayiYuzde: ondalikMetinSemasi,
  makineKullanimi,
  enKucukParca: z.number().int().nullable(),
  yenidenAyar: z.boolean(),
  ilkParca: z.enum(ILK_PARCA_SECIMLERI),
  kontrolTuru: z.enum(FASON_KONTROLLERI),
  muayeneSuresiSaat: ondalikMetinSemasi.nullable(),
  kontrolDisi: z.boolean(),
  fasonTuru: z.enum(FASON_TURLERI).nullable(),
  // 4477: sunucu her zaman yazar; bu alanlardan önce yazılmış istemci verisi geçerli kalsın diye isteğe bağlı.
  donusKontrolu: z.enum(DONUS_KONTROLLERI).nullable().optional(),
  kontrolBeklemeGun: z.number().int().nullable().optional(),
  muayene: muayeneTanimiSemasi.nullable().optional(),
  // 4366 a: adımdan sonraki, adetten bağımsız bekleme (dk); boş = bekleme yok.
  beklemeDk: ondalikMetinSemasi.nullable(),
  // ayarSuresiDk toplamdır: hazırlık + (ayar işaretliyse) ayar.
  hazirlikDk: ondalikMetinSemasi.nullable(),
  ayar: z.boolean(),
  ayarDk: ondalikMetinSemasi.nullable(),
  dal: dalAdi.nullable(),
  birlesen: z.array(dalAdi),
  // Boş: 1 (ana hat ve çarpansız dal adımı).
  adetCarpani: z.number().int().nullable(),
  cevrimdeParca: z.number().int(),
  // 4248 R: varsayılan giriş ve çıkış yeri; boş = istasyonun yeri. İsteğe bağlı: sunucu her zaman yazar.
  girisKonumId: KIMLIK.nullable().optional(),
  cikisKonumId: KIMLIK.nullable().optional(),
  // Türetilmiş öncüller: null tek hatlı rotadır (bağımlılık kuralı), boş dizi hiçbir adımı beklemez.
  onculler: z.array(oncul).nullable(),
  adaylar: z.array(z.object({
    kaynak: kaynakOzeti, ayarSuresiDk: ondalikMetinSemasi.nullable(), birimSureDk: ondalikMetinSemasi.nullable(),
    islemSuresiDk: ondalikMetinSemasi.nullable(), degisimSuresiDk: ondalikMetinSemasi.nullable(),
  })),
  // miktar bir adet içindir; toplamMiktar istenen ürün miktarı için (adım miktarı x miktar x (1 + fire)).
  bilesenler: z.array(z.object({ malzeme: urunOzeti, miktar: ondalikMetinSemasi, fireYuzde: ondalikMetinSemasi, toplamMiktar: ondalikMetinSemasi })),
  yanUrunler: z.array(z.object({ malzeme: urunOzeti, miktar: ondalikMetinSemasi })),
  // Aparatta malzeme, ölçü aletinde alet türü dolu; öteki null.
  ekipman: z.array(z.object({
    tur: z.enum(EKIPMAN_TURLERI), malzeme: urunOzeti.nullable(), aletTuru: z.object({ id: KIMLIK, ad: z.string() }).nullable(), aciklama: z.string().nullable(),
    adet: z.number().int(), asama: z.enum(EKIPMAN_ASAMALARI),
  })),
  akis: akisSemasi,
  // 3320 a: ara adımın çıktı kartı; null statülü ara hâl ya da son adım.
  ciktiMalzeme: urunOzeti.nullable(),
  // İstenen ürün miktarı için: fire payıyla büyümüş adım miktarı ve teorik süre (dk); süre eksikse ya da adım fasonsa null.
  adimMiktari: ondalikMetinSemasi,
  teorikSureDk: ondalikMetinSemasi.nullable(),
  talimat: z.object({ surum: z.number().int(), metin: z.string() }).nullable(),
});

export const revizyonAyrintisi = z.object({
  urun: urunOzeti,
  revizyon: revizyonOzeti.extend({
    kaynak: revizyonBaglantisi.nullable(),
    acan: adliKayit,
    gonderen: adliKayit.nullable(),
    gonderme: zaman.nullable(),
    onaylayan: adliKayit.nullable(),
    dortGozsuzOnay: z.boolean(),
    yururlugeAlan: adliKayit.nullable(),
    iptalEden: adliKayit.nullable(),
    iptalEtme: zaman.nullable(),
    duzenleyenler: z.array(adliKayit),
    // Son geri göndermenin nedeni; yeniden onaya gönderilince boşalır.
    geriGondermeNedeni: z.string().nullable(),
  }),
  adimlar: z.array(adimSemasi),
  miktar: ondalikMetinSemasi,
  // Toplam süre fason olmayan adımlarındır; biri süresizse null. Fason termin günleri ayrı toplanır: fason adım yoksa ya da
  // birinin termini boşsa null.
  ozet: z.object({
    toplamTeorikSureDk: ondalikMetinSemasi.nullable(), enUzunAdimOpNo: z.number().int().nullable(), adimSayisi: z.number().int(),
    fasonTerminGunu: z.number().int().nullable(),
  }),
  // Bu kullanıcının bu revizyonda şu an verebileceği komutlar.
  komutlar: z.array(revizyonKomutu),
});

export const rotaListesiCevabi = z.object({
  rotalar: z.array(z.object({
    urun: urunOzeti,
    yururlukte: revizyonBaglantisi.nullable(),
    acik: revizyonBaglantisi.extend({ durum: revizyonDurumu }).nullable(),
    revizyonSayisi: z.number().int(),
  })),
});

// Ana sayfa kartları: ürün listesini taşımadan açık revizyonu (taslak ya da onay bekliyor) olan ve açık revizyonu onay bekleyen ürün sayısı.
export const revizyonOzetiCevabi = z.object({ acikRevizyon: z.number().int(), onayBekleyen: z.number().int() });

// Ürünün bir rotası (3247 a): Standart rota türü yazılmamış her emirde kullanılır; öteki rota yalnız kendisine bağlı emir türlerinde.
export const rotaTanimi = z.object({
  id: KIMLIK,
  ad: z.string(),
  standart: z.boolean(),
  surum: KIMLIK,
  emirTurleri: z.array(z.enum(EMIR_TURLERI)),
  // Rotada açık revizyon yokken ve kullanıcı yazabiliyorsa bu rotada yeni taslak açılabilir.
  taslakAcilabilir: z.boolean(),
});

export const ROTA_ADI_EN_COK = 60;
const rotaAdi = z.string().trim().min(1).max(ROTA_ADI_EN_COK);
// 3411 a: yeni rota emir türüyle açılır. 3482-1 b: ad serbesttir; verilmezse türün adı olur. Seri'nin rotası ürünün Standart rotasıdır, ayrıca açılmaz.
export const rotaEkleGovdesi = z.object({
  // 3647: 'seri' yalnız rotası olmayan ürünün ilk (Standart) rotasını verilen adla açar; rotası olan üründe sunucu 409 verir.
  emirTuru: z.enum(ELLE_SECILEN_TURLER),
  ad: rotaAdi.optional(),
}).strict();
export const rotaAdiGovdesi = z.object({ ad: rotaAdi, surum: KIMLIK });
// Rotaya bağlı emir türleri bütünüyle yazılır; başka rotaya bağlı tür bu rotaya taşınır. Standart rotaya tür yazılmaz.
export const rotaTurleriGovdesi = z.object({ emirTurleri: z.array(z.enum(ELLE_SECILEN_TURLER)).max(ELLE_SECILEN_TURLER.length), surum: KIMLIK });
export const rotaParametresi = urunParametresi.extend({ rotaId: yolKimligi });

export const urunRevizyonlariCevabi = z.object({
  urun: urunOzeti,
  revizyonlar: z.array(revizyonOzeti),
  rotalar: z.array(rotaTanimi),
  // Açık revizyon yokken ve kullanıcı yazabiliyorsa yeni taslak açılabilir.
  taslakAcilabilir: z.boolean(),
  // Rotası olmayan üründe kartın operasyonları (#688): sayı ve tipi katalogda bulunmayan satırların adları; kartta operasyon yoksa
  // ya da ürünün rotası varsa null.
  kartOperasyonlari: z.object({ sayi: z.number().int().positive(), eslesmeyen: z.array(z.string()) }).nullable(),
});

export const sablonSemasi = z.object({
  id: KIMLIK, ad: z.string(), varsayilan: z.boolean(), surum: KIMLIK,
  aciklama: z.string().nullable(), oneriSozcukleri: z.array(z.string()), aktif: z.boolean(),
  // Bu şablondan açılan revizyon sayısı ve sonuncusunun açılışı; bağ 3273 göçünden önce tutulmadığı için eski rotalar sayılmaz.
  kullanim: z.object({ revizyon: z.number().int().nonnegative(), son: z.string().nullable() }),
  adimlar: z.array(z.object({ sira: KIMLIK, operasyonTipi: z.object({ id: KIMLIK, kod: z.string(), ad: z.string(), aktif: z.boolean() }), ad: z.string(),
    // null: adımın kendi değeri yok. Alan yalnız rota okuyana döner.
    deger: sablonAdimDegeri.nullable().optional(),
  })),
});
export const sablonlarCevabi = z.object({ sablonlar: z.array(sablonSemasi) });
export const sablonCevabi = z.object({ sablon: sablonSemasi });

export const farkCevabi = z.object({ karsilastirilan: revizyonBaglantisi.nullable(), farklar: z.array(z.string()) });

export const agacCevabi = z.object({
  urun: urunOzeti,
  miktar: ondalikMetinSemasi,
  dugumler: z.array(z.object({
    // Kökün çocukları 1'den başlar; üst düğüm, listedeki sırası (null: köke bağlı).
    derinlik: z.number().int(),
    ust: z.number().int().nullable(),
    malzeme: urunOzeti,
    opNo: z.number().int(),
    birimMiktar: ondalikMetinSemasi,
    fireYuzde: ondalikMetinSemasi,
    toplamMiktar: ondalikMetinSemasi,
    // Mamul bileşenin açıldığı yürürlükteki revizyon; mamul değilse ya da rotası yoksa null.
    revizyon: revizyonBaglantisi.nullable(),
  })),
  // Malzeme başına toplam ihtiyaç (yalnız hammadde ve sarf; mamul ara ürün olarak açılır).
  toplamlar: z.array(z.object({ malzeme: urunOzeti, miktar: ondalikMetinSemasi })),
});

export const seceneklerCevabi = z.object({
  // Katalog: yeni adıma varsayılan süreler öneri olarak kopyalanır; kullanim, yürürlükteki ve açık revizyonlardaki adım sayısı.
  // grup ve grupAdi, adımdaki tip listesini bölümlemek içindir; ad sunucudan gelir, istemci listeyi kopyalamaz.
  operasyonTipleri: z.array(z.object({
    id: KIMLIK, kod: z.string(), ad: z.string(), kisaltma: z.string(), grup: z.enum(OPERASYON_GRUP_KODLARI), grupAdi: z.string(), aktif: z.boolean(),
    varsayilanAyarDk: ondalikMetinSemasi.nullable(), varsayilanBirimDk: ondalikMetinSemasi.nullable(), kullanim: z.number().int(),
  })),
  // Seçilebilir kaynaklar istasyonlarına göre: makineler ve kişiler. İstasyonu bilinmeyen kişiler ayrı listededir.
  istasyonlar: z.array(istasyonOzeti.extend({ makineler: z.array(kaynakOzeti), kisiler: z.array(kaynakOzeti) })),
  istasyonsuzKisiler: z.array(kaynakOzeti),
  // Adıma kaynak olarak seçilebilen fason firmalar (finansın kullanımdaki, fason işaretli firmaları).
  fasonFirmalar: z.array(adimKaynakOzeti),
});

/* ---------------- adım adım talimat (989 a, 993 a) ---------------- */

// Adımlı talimatın her adımı bir kontrol noktası taşıyabilir; zorunlu nokta geçilmeden terminal sonraki adıma geçirmez.
export const KONTROL_TURLERI = ['yok', 'onay', 'olcum', 'foto', 'secim'] as const;
// İş emri kontrol listesi en çok 30 maddedir; adım başlığı madde adı olur, sayılar bu yüzden ona eşit.
export const AZAMI_TALIMAT_ADIMI = 30;
export const AZAMI_ADIM_BASLIGI = 120;
export const AZAMI_ADIM_METNI = 2000;
export const AZAMI_KONTROL_SECENEGI = 10;
const kisaMetin = (azami: number) => z.string().trim().max(azami);
export const kontrolSemasi = z.discriminatedUnion('tur', [
  z.object({ tur: z.literal('yok') }),
  z.object({ tur: z.literal('onay') }),
  // Sınırlar boş olabilir: şablonda değer üründen ürüne değişir, talimatı yazan doldurur.
  z.object({
    tur: z.literal('olcum'), ad: metin(60, 'Ölçümün adı zorunlu.'), alt: z.number().finite().nullable(), ust: z.number().finite().nullable(), birim: kisaMetin(12),
  }),
  z.object({ tur: z.literal('foto'), aciklama: kisaMetin(120).nullable() }),
  z.object({ tur: z.literal('secim'), secenekler: z.array(metin(60, 'Seçenek boş olamaz.')).min(2, 'Seçimde en az iki seçenek olur.').max(AZAMI_KONTROL_SECENEGI) }),
]);
// Medya (995 a): resim en çok 10 MB, video en çok 200 MB ve 3 dakika (süreyi istemci ölçer), ürünün bütün talimatlarında en çok 1 GB.
export const MEDYA_TURLERI = ['resim', 'video'] as const;
export const MEDYA_SINIRI = { resimBayt: 10 * 1024 ** 2, videoBayt: 200 * 1024 ** 2, videoSaniye: 180, urunBayt: 1024 ** 3 } as const;
export const AZAMI_ADIM_MEDYASI = 5;
export const medyaGirdisi = z.object({ ozet: z.string().regex(/^[0-9a-f]{64}$/, 'Geçersiz dosya özeti.'), ad: metin(120, 'Dosya adı zorunlu.') });
const medyaSemasi = z.object({ ozet: z.string(), ad: z.string(), tur: z.enum(MEDYA_TURLERI), boyut: z.number().int().positive() });
export const medyaParametresi = z.object({ ozet: z.string().regex(/^[0-9a-f]{64}$/) });
// Adımın hedef süresi (2098-8 a), dakika: boş olabilir; operatöre gösterilmez, planlama geçen süreyle karşılaştırır.
export const AZAMI_HEDEF_SURE_DK = 1440;
const hedefSuresi = z.number().int('Hedef süre tam dakika olur.').min(1, 'Hedef süre en az 1 dakika.').max(AZAMI_HEDEF_SURE_DK, 'Hedef süre en çok 1440 dakika.');
export const talimatAdimiGirdisi = z.object({
  baslik: metin(AZAMI_ADIM_BASLIGI, 'Adım başlığı zorunlu.'),
  metin: kisaMetin(AZAMI_ADIM_METNI).nullable().transform((x) => (x === '' ? null : x)),
  kontrol: kontrolSemasi,
  zorunlu: z.boolean(),
  medya: z.array(medyaGirdisi).max(AZAMI_ADIM_MEDYASI).prefault([]),
  asama: z.enum(TALIMAT_ASAMALARI).prefault(VARSAYILAN_TALIMAT_ASAMASI),
  hedefSureDk: hedefSuresi.nullable().prefault(null),
});
const talimatAdimlari = z.array(talimatAdimiGirdisi).min(1, 'En az bir adım gerekir.').max(AZAMI_TALIMAT_ADIMI);
// Adımlar şablondan kopyalandıysa şablonun kimliği ve ekranın gördüğü sürümü (2588 a); sunucu sürümü denetler ve kökeni kaydeder.
// Verilmezse köken dayanılan yayın sürümünden devralınır (düzenlenen kopya kökenini taşır); null kökeni kaldırır.
const kaynakSablonGirdisi = z.object({ id: KIMLIK, surum: KIMLIK });
// okunanSurum: talimatYazGovdesi'ndeki gibi; adımlı yazım da yeni bir talimat sürümüdür.
export const adimliTalimatYazGovdesi = z.object({
  opNo: KIMLIK, ...REVIZYON_SECIMI, okunanSurum: KIMLIK.nullable(), adimlar: talimatAdimlari, kaynakSablon: kaynakSablonGirdisi.nullable().optional(),
});
export const talimatAdimiSemasi = z.object({
  sira: KIMLIK, baslik: z.string(), metin: z.string().nullable(), kontrol: kontrolSemasi, zorunlu: z.boolean(), medya: z.array(medyaSemasi),
  asama: z.enum(TALIMAT_ASAMALARI), hedefSureDk: z.number().int().nullable(),
});

// adimli false: düz metinle yazılmış eski sürüm; tek adım olarak okunur (993 a, göçle taşınmaz).
// taslak (1194 b): OP'nin yayınlanmamış taslağı; yoksa null. tabanSurum taslağın dayandığı son yayın sürümüdür.
// koken (2588 a): sürüm ya da taslak hangi şablonun hangi sürümünden kopyalandı; null: elle yazıldı ya da kökeni bilinmiyor.
const talimatKokeni = z.object({ sablon: z.object({ id: KIMLIK, kod: z.string(), ad: z.string() }), surum: KIMLIK }).nullable();
export const talimatlarCevabi = z.object({
  surumler: z.array(z.object({
    surum: z.number().int(), metin: z.string(), yazan: adliKayit, yazma: zaman, adimli: z.boolean(), adimlar: z.array(talimatAdimiSemasi), koken: talimatKokeni,
  })),
  // sahne (3846 1b): taslakla birlikte kaydedilen 3B sahne; yayınlanınca yeni sürümün ilk sahnesi olur. Sahnesiz taslakta alan yoktur.
  taslak: z.object({
    surum: KIMLIK, tabanSurum: KIMLIK.nullable(), yazan: adliKayit, yazma: zaman, adimlar: z.array(talimatAdimiSemasi), koken: talimatKokeni,
    sahne: z.lazy(() => taslakSahnesiSemasi).optional(),
  }).nullable(),
});

// 4472: adım listesinin talimat işareti; ekrandaki revizyonda ürünün yayında talimatı olan OP'ler (talimatı olmayan OP listede yoktur).
export const talimatOzetiSorgusu = z.object({ revizyonId: z.coerce.number<number>().pipe(KIMLIK) });
export const talimatOzetiCevabi = z.object({ adimlar: z.array(z.object({ opNo: z.number().int(), surum: z.number().int() })) });
// 4472: yürürlükteki rotalarda kullanılıp emre gelen şablonu olmayan operasyon tipleri (fason adımlar sayılmaz).
export const talimatEksikTipleriCevabi = z.object({ tipler: z.array(z.object({ id: KIMLIK, kod: z.string(), ad: z.string() })) });

// Taslak kaydı (1194 b): okunanSurum ekranın gördüğü son yayın sürümü, taslakSurum düzenlenen taslağın sürümü (yeni taslakta null).
// kaynakSablon (2588 a): verilmezse taslağın kökeni korunur (yeni taslakta dayanılan yayın sürümünden devralınır), null kökeni kaldırır.
export const talimatTaslakKaydetGovdesi = z.object({
  opNo: KIMLIK, ...REVIZYON_SECIMI, okunanSurum: KIMLIK.nullable(), taslakSurum: KIMLIK.nullable(), adimlar: talimatAdimlari, kaynakSablon: kaynakSablonGirdisi.nullable().optional(),
  // sahne (3846 1b): verilmezse taslağın sahnesi korunur (silinen adımların hareketi düşer), null sahneyi kaldırır.
  sahne: z.lazy(() => taslakSahnesiSemasi).nullable().optional(),
});
export const talimatTaslakKomutGovdesi = z.object({ opNo: KIMLIK, ...REVIZYON_SECIMI, taslakSurum: KIMLIK });

// Başka rotadan alınan adımların şartnameleri: kaçı geldi, hangisi neden gelmedi. Alınan adım yoksa yazılmaz.
export const sartnameKopyasi = z.object({
  gelen: z.number().int().nonnegative(),
  gelmeyen: z.array(z.object({ opNo: KIMLIK, adim: z.string(), sartname: z.string().nullable(), neden: z.string() })),
});
export type SartnameKopyasi = z.output<typeof sartnameKopyasi>;
export const komutCevabi = z.object({ id: KIMLIK, durum: revizyonDurumu, surum: KIMLIK, sartnameKopyasi: sartnameKopyasi.optional() });
// Onay yazıldı ama revizyon değişiklik emri istediği için yürürlüğe girmedi (4952).
export const onaylaCevabi = komutCevabi.extend({ yururlukEngeli: yururlukUyarisi.optional() });
// Karttan kendiliğinden açılan ilk rota taslaklarının sayısı (#688).
export const karttanTaslaklarCevabi = z.object({ acilan: z.number().int().nonnegative() });
// acildi: taslak açıldı (revizyon dolu); bekliyor: kart henüz kullanımda değil, istek kaydedildi (revizyon null).
export const kopyaIstegiCevabi = z.object({ durum: z.enum(['acildi', 'bekliyor']), revizyon: komutCevabi.nullable() });

/* ---------------- süreler (teorik ve gerçekleşen) ---------------- */

export const GERCEKLESEN_TURLERI = ['hazirlik', 'islem', 'degisim'] as const;
// Defter (169 c, 171 a): elle ve terminal satırı ölçümdür, plan kullanmaz; kabul, ölçümün teorik süreye yazıldığı kaydıdır. "İşlem" ölçümü
// değişim dahil birim süredir (170 b).
export const GERCEKLESEN_KAYNAKLARI = ['elle', 'terminal', 'kabul'] as const;
export const gerceklesenTuru = z.enum(GERCEKLESEN_TURLERI);
export const adimParametresi = z.object({ id: yolKimligi });
export const surelerSorgusu = z.object({ makineId: z.coerce.number<number>().pipe(KIMLIK).optional() });

// Elle ölçüm: süre boşsa o türün bekleyen ölçümü boşaltılır. okunanId, yazarın gördüğü son satırdır (tür ve makine için; hiç yoksa null):
// arada başkası yazdıysa reddedilir. Makine boşsa ölçüm operasyonun her kaynağı içindir.
export const gerceklesenSureGovdesi = z.object({
  tur: gerceklesenTuru,
  sureDk: sure(99_999).nullable(),
  makineId: KIMLIK.nullable(),
  okunanId: KIMLIK.nullable(),
});

// Ölçümün kabulü: değer ürünün açık taslağına (yoksa yürürlükteki revizyondan açılan taslağa) teorik süre olarak yazılır. Makine boşsa
// adımın kendi süresi, makine verilirse o makinenin (adımın kaynağı ya da adayı) süresi değişir; okunanId elle girişteki gibidir.
// deger (2564 a): "ortanca" bu görünümdeki ölçüm penceresinin ortancasını yazar, olcumId pencerenin son ölçümü olmalıdır; gelmeyen ya da
// "olcum" seçilen ölçümün kendisini yazar.
export const gerceklesenKabulGovdesi = z.object({
  tur: gerceklesenTuru,
  olcumId: KIMLIK,
  deger: z.enum(['olcum', 'ortanca']).optional(),
  makineId: KIMLIK.nullable(),
  okunanId: KIMLIK.nullable(),
});

// Bekleyen ölçüm: bu görünümdeki son boşaltmadan (boş elle satırı) sonraki son elle ya da terminal satırı; kabul edilen ölçüm revizyon
// yürürlüğe girene kadar görünür. Terminal satırı ölçüldüğü iş emrini taşır.
const olcumKaydi = z.object({
  id: KIMLIK, sureDk: ondalikMetinSemasi, kaynak: z.enum(['elle', 'terminal']), isEmriId: KIMLIK.nullable(), makineId: KIMLIK.nullable(),
  yazan: adliKayit, zaman,
});
const turBasina = <T extends z.ZodTypeAny>(t: T) => z.object({ hazirlik: t, islem: t, degisim: t });
// 2564 a: bekleyen ölçümle aynı penceredeki (son boşaltmadan sonraki) ölçümlerin sayısı, ortancası ve aralığı.
const olcumOzetiSemasi = z.object({ n: z.number().int().positive(), ortancaDk: ondalikMetinSemasi, enAzDk: ondalikMetinSemasi, enCokDk: ondalikMetinSemasi });

export const surelerCevabi = z.object({
  revizyon: revizyonBaglantisi.extend({ durum: revizyonDurumu, malzemeId: MALZEME_KIMLIGI }),
  // Ölçümler bu makine içindir (verilmediyse her makinenin ölçümü).
  makineId: KIMLIK.nullable(),
  adimlar: z.array(z.object({
    adimId: KIMLIK,
    opNo: z.number().int(),
    sira: z.number().int(),
    ad: z.string(),
    operasyonTipi: z.object({ id: KIMLIK, kod: z.string(), ad: z.string() }),
    kaynak: adimKaynagiCevabi.nullable(),
    teorik: z.object({
      hazirlikDk: ondalikMetinSemasi.nullable(), islemDk: ondalikMetinSemasi.nullable(), degisimDk: ondalikMetinSemasi.nullable(),
      degisimOraniYuzde: ondalikMetinSemasi.nullable(),
    }),
    // Elle girişte ve kabulde okunanId olarak gönderilecek son satır (değeri ne olursa olsun); hiç yoksa null.
    sonKayit: turBasina(KIMLIK.nullable()),
    olcum: turBasina(olcumKaydi.nullable()),
    ozet: turBasina(olcumOzetiSemasi.nullable()),
    // Planın kullandığı süre: teorik (169 c).
    etkin: z.object({
      hazirlikDk: ondalikMetinSemasi.nullable(), birimSureDk: ondalikMetinSemasi.nullable(),
      islemDk: ondalikMetinSemasi.nullable(), degisimDk: ondalikMetinSemasi.nullable(), degisimOraniYuzde: ondalikMetinSemasi.nullable(),
    }),
    fason: z.boolean(),
  })),
});

// Kabulün yazdığı taslak ve onun süreleri; plan yeni süreyi taslak yürürlüğe girince kullanır.
// uyari: ölçüm yürürlükteki revizyondan açılmamış taslağa yazıldıysa (ROT-4) ya da ortanca 3'ten az ölçümden kabul edildiyse (2564 a) dolu;
// kabul yine yapılmıştır.
export const gerceklesenKabulCevabi = z.object({ taslak: komutCevabi, sureler: surelerCevabi, uyari: z.string().nullable() });

export type RevizyonDurumu = z.output<typeof revizyonDurumu>;
export type Bagimlilik = z.output<typeof bagimlilik>;
export type MakineKullanimi = z.output<typeof makineKullanimi>;
export type RevizyonKomutu = z.output<typeof revizyonKomutu>;
export type UrunOzeti = z.output<typeof urunOzeti>;
export type RevizyonOzeti = z.output<typeof revizyonOzeti>;
export type Adim = z.output<typeof adimSemasi>;
export type AdimGirdisi = z.output<typeof adimGirdisi>;
export type EkipmanGirdisi = z.output<typeof ekipmanGirdisi>;
export type EkipmanTuru = (typeof EKIPMAN_TURLERI)[number];
export type EkipmanAsamasi = (typeof EKIPMAN_ASAMALARI)[number];
export type KaydetGovdesiCikti = z.output<typeof kaydetGovdesi>;
export type KaydetGovdesi = z.input<typeof kaydetGovdesi>;
export type TaslakAcGovdesi = z.input<typeof taslakAcGovdesi>;
export type SurumGovdesi = z.input<typeof surumGovdesi>;
export type OnaylaGovdesi = z.input<typeof onaylaGovdesi>;
export type KopyalaGovdesi = z.input<typeof kopyalaGovdesi>;
export type KopyaIsteGovdesi = z.input<typeof kopyaIsteGovdesi>;
export type KopyaIstegiCevabi = z.output<typeof kopyaIstegiCevabi>;
export type SablonAdimDegeri = z.output<typeof sablonAdimDegeri>;
export type SablonYazGovdesi = z.input<typeof sablonYazGovdesi>;
export type SablonKaydetGovdesi = z.input<typeof sablonKaydetGovdesi>;
export type SablonDurumGovdesi = z.input<typeof sablonDurumGovdesi>;
export type Sablon = z.output<typeof sablonSemasi>;
export type SablonlarCevabi = z.output<typeof sablonlarCevabi>;
export type SablonCevabi = z.output<typeof sablonCevabi>;
export type TalimatYazGovdesi = z.input<typeof talimatYazGovdesi>;
export type RevizyonAyrintisi = z.output<typeof revizyonAyrintisi>;
export type RotaListesiCevabi = z.output<typeof rotaListesiCevabi>;
export type RevizyonOzetiCevabi = z.output<typeof revizyonOzetiCevabi>;
export type UrunRevizyonlariCevabi = z.output<typeof urunRevizyonlariCevabi>;
export type FarkCevabi = z.output<typeof farkCevabi>;
export type AgacCevabi = z.output<typeof agacCevabi>;
export type SeceneklerCevabi = z.output<typeof seceneklerCevabi>;
export type TalimatlarCevabi = z.output<typeof talimatlarCevabi>;
export type TalimatOzetiCevabi = z.output<typeof talimatOzetiCevabi>;
export type TalimatEksikTipleriCevabi = z.output<typeof talimatEksikTipleriCevabi>;
export type KomutCevabi = z.output<typeof komutCevabi>;
export type GerceklesenSureGovdesi = z.input<typeof gerceklesenSureGovdesi>;
export type GerceklesenKabulGovdesi = z.input<typeof gerceklesenKabulGovdesi>;
export type GerceklesenKabulCevabi = z.output<typeof gerceklesenKabulCevabi>;
export type SurelerCevabi = z.output<typeof surelerCevabi>;
export type GerceklesenTuru = (typeof GERCEKLESEN_TURLERI)[number];
export type GerceklesenKaynagi = (typeof GERCEKLESEN_KAYNAKLARI)[number];

// Malzemeler bölümü: kartların hangi rotalarda kullanıldığı (yürürlükteki ve açık revizyonlar; bileşen ya da yan ürün olarak).
export const kullanimSorgusu = z.object({ malzemeIdleri: z.string().regex(/^\d+(,\d+){0,199}$/).transform((m) => m.split(',').map(Number)) });
export const kullanimCevabi = z.object({
  kullanimlar: z.array(z.object({
    malzemeId: z.number().int(), urun: urunOzeti, revizyon: z.object({ id: KIMLIK, harf: z.string(), durum: z.enum(REVIZYON_DURUMLARI) }),
    opNo: z.number().int(), adimAdi: z.string(), rol: z.enum(['bilesen', 'yan']),
  })),
});
export type KullanimCevabi = z.output<typeof kullanimCevabi>;

export type KaynakGirdisi = z.input<typeof kaynakGirdisi>;
export type KaynakOzeti = z.output<typeof kaynakOzeti>;
export type AdimKaynakOzeti = z.output<typeof adimKaynakOzeti>;
export type AdimKaynagiCevabi = z.output<typeof adimKaynagiCevabi>;
export type AdimKaynakGirdisi = z.input<typeof adimKaynakGirdisi>;

// Rotanın emre kopyalanması (karar K1): yürürlükteki revizyondan üretim emri açılır; her adım bir iş emri olur.
export const emreKopyalaGovdesi = z.object({
  adet: z.number().int().positive('Adet sıfırdan büyük olmalı.').max(TAM_SAYI_UST),
  // Biçim ve takvim ayrı denetlenir: 2026-13-45 genel tarih hatasına düşmeden alanıyla reddedilir.
  teslim: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Teslim YYYY-AA-GG olmalı.').pipe(tarihSemasi).nullable(),
  // İlk sistemin emir formu: öncelik (1 acil - 4 düşük), başlangıç ve açıklama; verilmezse uretim-emirleri varsayılanı.
  oncelik: z.number().int().min(1, 'Öncelik 1-4 olmalı.').max(4, 'Öncelik 1-4 olmalı.').optional(),
  baslangic: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Başlangıç YYYY-AA-GG olmalı.').pipe(tarihSemasi).nullish(),
  aciklama: z.string().trim().max(300, 'Açıklama en çok 300 karakter.').nullish(),
  // Taslak emir plana alınana dek terminale düşmez (prototip: taslak -> Plana al -> serbest).
  taslak: z.boolean().optional(),
  // Projesiz emir yalnız stok, rework ve bakım-deneme türünde açılır (224); öteki türde boş proje 400 döner. Projenin geçerliliğini ve
  // türe göre zorunluluğunu uretim-emirleri denetler.
  projeId: KIMLIK.nullish(),
  // 176 a: emir bu sipariş satırını üretir; satırın projenin siparişinde olduğunu uretim-emirleri denetler (değilse 409).
  siparisSatiriId: KIMLIK.nullish(),
  // 3244 b: emir satırın bu üretim çeşidi partisinden açılır; tür partiden gelir, partinin satırını uretim-emirleri denetler.
  siparisPartiId: KIMLIK.nullish(),
  // Girdiler serbest stoktan emre ayrılsın (rezerve); yetmeyen kısım mal kabulde öncelik sırasıyla gelir. Formda varsayılan açık.
  stoktanRezerve: z.boolean().optional(),
  // Emrin türü (kart #699, borç R13): ekranda seçilen etiket; verilmezse uretim-emirleri varsayılanı (seri). Telafi burada açılmaz (4322).
  emirTuru: z.enum(ELLE_SECILEN_TURLER).optional(),
  // 1476: tek emir çok katmanlı reçetenin tamamını taşır (patlamış rota). Stoktan karşılanacak düğümler (1483 a) emre girmez.
  cokKatmanli: z.boolean().optional(),
  stoktanDugumler: z.array(DUGUM_YOLU).max(200).optional(),
  // 3296 (Risk N2): rota formda elle seçildi. Verilmezse revizyon emrin türünün rotasından olmalı (değilse 409).
  rotaElle: z.boolean().optional(),
  // 3438 a: kart ailesinin yürürlükteki revizyonu değilse ve emir sipariş kalemine bağlı değilse zorunlu; uretim-emirleri denetler.
  eskiRevizyonGerekcesi: z.string().trim().max(300, 'Gerekçe en çok 300 karakter.').nullish(),
  // 3755: emre sabitlenecek parça (çizim) revizyonu; kartın çiziminin yayına girmiş bir revizyonu olmalı (uretim-emirleri denetler).
  // Verilmezse kartın yayındaki çizimi.
  parcaCizimRevizyonId: KIMLIK.nullish(),
  // 4309 D2: patlatma bu katta durur (çok katmanlı emirde); altındaki parça emre girmez, tüketen adımda bileşen kalır. Seçilen kesilen
  // parçalara (ayriEmirDugumleri) aynı işlemde tek katmanlı ayrı emir açılır; kesilmeyen ya da rotasız düğüm 422.
  seviye: z.number().int().min(1).max(5).optional(),
  ayriEmirDugumleri: z.array(DUGUM_YOLU).max(200).optional()
    .refine((x) => x === undefined || new Set(x).size === x.length, 'Aynı parça iki kez seçildi.'),
});
// uyarilar (3755): açılışı durdurmayan notlar (ör. rotanın çizimi seçilen parça revizyonundan farklı). İsteğe bağlı: sunucu her zaman yazar.
// altEmirler (4309 D2): seviyeyle açılan emirde seçilen kesilen parçalar için açılan emirler (seçim yoksa boş); seviyesiz emirde yok.
export const emreKopyalaCevabi = z.object({
  uretimEmriId: KIMLIK, isEmriIdleri: z.array(KIMLIK), uyarilar: z.array(z.string()).optional(),
  altEmirler: z.array(z.object({ uretimEmriId: KIMLIK, emirNo: z.string(), malzemeNo: MALZEME_KIMLIGI, dugum: z.string(), adet: z.number().int().positive() })).optional(),
});

// Excel ile toplu emir (2627): her satır ürünün yürürlükteki revizyonundan emre-kopyala ile açılır, hepsi tek işlemde; biri reddedilirse
// hiçbiri açılmaz. Çok katmanlı emir ve stoktan düğüm seçimi sayfada tek tek yapılır. Emir başına iş emirleri ve rezerve açıldığı için
// satır sınırı genel toplu sınırdan küçüktür.
export const EMIR_TOPLU_EN_COK = 200;
export const emreKopyalaTopluSatiri = emreKopyalaGovdesi.omit({ cokKatmanli: true, stoktanDugumler: true, seviye: true, ayriEmirDugumleri: true, siparisSatiriId: true, siparisPartiId: true, rotaElle: true, parcaCizimRevizyonId: true })
  .extend({ satir: z.number().int().min(1).max(1_048_576), urunId: KIMLIK }).strict();
export const emreKopyalaTopluGovdesi = z.object({
  satirlar: z.array(emreKopyalaTopluSatiri).min(1).max(EMIR_TOPLU_EN_COK)
    .refine((x) => new Set(x.map((y) => y.satir)).size === x.length, 'Satır numarası iki kez var.'),
}).strict();
// seriyeDusen (3411 a): türünün yürürlükte rotası olmadığı için Seri rotasıyla açılan emir sayısı.
export const emreKopyalaTopluCevabi = z.object({ eklenen: z.number().int().min(0), guncellenen: z.number().int().min(0), seriyeDusen: z.number().int().min(0) });
export type EmreKopyalaTopluSatiri = z.input<typeof emreKopyalaTopluSatiri>;
export type EmreKopyalaTopluGirdisi = z.output<typeof emreKopyalaTopluGovdesi>;
export type EmreKopyalaTopluCevabi = z.output<typeof emreKopyalaTopluCevabi>;

// Excel ile rota adımları (2627, Ürün ve rotalar): satır bir ürünün bir adımıdır. Ürünün açık taslağı varsa ona, yoksa yürürlükteki
// revizyondan (o da yoksa boş) açılan taslağa yazılır; onaya gönderilmez. OP numarası dolu satır o adımı günceller, boş satır yeni adımdır
// (numarayı sunucu verir). Güncellemede gelmeyen alan değişmez; dosyada olmayan adım silinmez. Hepsi tek işlemde; biri reddedilirse hiçbiri kalmaz.
export const ROTA_TOPLU_EN_COK = TOPLU_EN_COK_SATIR;
// Önizlemenin okuduğu revizyon (Veri koşulu): açık revizyon ya da yürürlükteki, sürümüyle; ürünün hiç revizyonu yoksa null. Yazım anında
// ürünün durumu bu değilse (taslak değişti, açıldı ya da yürürlükteki değişti) satır reddedilir: OP numarası başka adımı gösterebilir.
export const rotaExcelDayanagi = z.object({ revizyonId: KIMLIK, surum: z.number().int().min(0) }).strict().nullable();
export const rotaAdimTopluSatiri = z.object({
  satir: z.number().int().min(1).max(1_048_576),
  urunId: MALZEME_KIMLIGI,
  dayanak: rotaExcelDayanagi,
  opNo: KIMLIK.nullable(),
  operasyonTipiId: KIMLIK.optional(),
  ad: metin(80, 'Adım adı zorunlu.').optional(),
  // Excel'de istasyon ya da makine seçilir; kişi ve fason kaynağı sayfada verilir.
  kaynak: z.object({ tur: z.enum(['istasyon', 'makine']), id: KIMLIK }).strict().optional(),
  ayarSuresiDk: sure(99_999).optional(),
  birimSureDk: z.number().positive('Birim süre sıfırdan büyük olmalı.').max(99_999).optional(),
}).strict();
const dayanakMetni = (d: z.output<typeof rotaExcelDayanagi>): string => (d === null ? '-' : `${String(d.revizyonId)}:${String(d.surum)}`);
export const rotaAdimTopluGovdesi = z.object({
  satirlar: z.array(rotaAdimTopluSatiri).min(1).max(ROTA_TOPLU_EN_COK)
    .refine((x) => new Set(x.map((y) => y.satir)).size === x.length, 'Satır numarası iki kez var.')
    .refine((x) => {
      const n = x.flatMap((y) => (y.opNo === null ? [] : [`${String(y.urunId)}|${String(y.opNo)}`]));
      return new Set(n).size === n.length;
    }, 'Aynı ürünün aynı adımı dosyada iki kez var.')
    .refine((x) => {
      const d = new Map<number, string>();
      return x.every((y) => (d.get(y.urunId) ?? d.set(y.urunId, dayanakMetni(y.dayanak)).get(y.urunId)) === dayanakMetni(y.dayanak));
    }, 'Aynı ürünün satırları farklı revizyona dayanıyor.'),
}).strict();
// Excel'in açtığı yeni adımın Excel'de olmayan alanları (sayfadaki "adım ekle" ile aynı seçimler; sayfa ekranın alan adlarını kullanır).
export const YENI_ADIM_VARSAYILANI = {
  islemSuresiDk: null, degisimSuresiDk: null, terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, firePayiYuzde: 0, makineKullanimi: 'tek',
  enKucukParca: null, yenidenAyar: false, ilkParca: 'yok', kontrolTuru: 'gkk', muayeneSuresiSaat: null, hazirlikDk: null, ayar: true, ayarDk: null, dal: null, adetCarpani: null, cevrimdeParca: 1,
} as const;
// taslaklar: Excel'in yazdığı (açtığı ya da değiştirdiği) taslak revizyon sayısı.
export const rotaAdimTopluCevabi = z.object({ eklenen: z.number().int().min(0), guncellenen: z.number().int().min(0), taslaklar: z.number().int().min(0) });
export type RotaAdimTopluSatiri = z.input<typeof rotaAdimTopluSatiri>;
export type RotaAdimTopluGirdisi = z.output<typeof rotaAdimTopluGovdesi>;
export type RotaAdimTopluCevabi = z.output<typeof rotaAdimTopluCevabi>;

// Patlamış rota (1476, 1481 a): donmuş anlık görüntü; düğüm yolu "0" kök, "0.2" kökün 2. ürün bileşeni.
export const patlatmaParametresi = z.object({ id: yolKimligi });
export const patlatmaCevabi = z.object({
  id: KIMLIK,
  kokMalzemeId: KIMLIK,
  kokRevizyonId: KIMLIK,
  zaman,
  satirlar: z.array(z.object({
    sira: KIMLIK, dugum: DUGUM_YOLU, katman: z.number().int().min(0), malzemeId: KIMLIK, revizyonId: KIMLIK, rotaAdimiId: KIMLIK,
    kaynakOpNo: KIMLIK, birimCarpani: z.string(), tuketenDugum: DUGUM_YOLU.nullable(), tuketenOpNo: KIMLIK.nullable(),
  })),
});
export type PatlatmaCevabi = z.output<typeof patlatmaCevabi>;
// Patlamış rota önizlemesi (1476-F): çok katmanlı emrin bugünkü yürürlükteki rotalarla nasıl açılacağı; yazma yoktur, patlatma kaydı açılmaz.
// Patlatma kurulamazsa (döngü, katman sınırı) `ileti` dolu, düğümler boştur. Kurulur ama çok katmanlı emir açılamazsa (kesirli ya da 1000 üstü
// kök başına adet, uzun dal adı) `engel` doludur; düğümler yine gösterilir. Emir op numarası alt düğümlerde açılıştakiyle aynıdır.
// 2557: önizleme sipariş miktarıyla da hesaplanır (boş: 1); her sayı kökün 1 adedi için ve bu miktar için verilir.
// 4309: seviye verilirse patlatma o katta durur; altındaki parça açılmaz, tüketen adımın girdisi kalır. Boş: bütün katlar.
export const patlatmaOnizlemeSorgusu = z.object({
  miktar: z.coerce.number<number>().int().positive().max(1_000_000).prefault(1),
  seviye: z.coerce.number<number>().int().min(1).max(5).optional(),
});
const onizlemeMiktari = z.object({ kokBasina: ondalikMetinSemasi, siparis: ondalikMetinSemasi });
// 2610 a: ara adımın çıktısı. Çıktı kartlı adımda kart o karttır ve statu null; statülü adımda kart statüdeki taşınan malzemedir. statu null:
// statü henüz açılmadı (hiç sayım yok). stok: statüdeki (çıktı kartında statüsüz) bakiye; toplam bütün kalite, planaSayilan yalnız plana sayılan
// kalite. Bakiye yoksa null, sıfır uydurulmaz. Gösterilecek miktarı ekran seçer (2622).
const araHalSemasi = z.object({
  statu: z.object({ id: KIMLIK, ad: z.string() }).nullable(),
  kart: urunOzeti.nullable(),
  stok: z.object({ toplam: ondalikMetinSemasi, planaSayilan: ondalikMetinSemasi }).nullable(),
});
export const patlatmaOnizlemeCevabi = z.object({
  kokRevizyon: revizyonBaglantisi,
  miktar: ondalikMetinSemasi,
  ileti: z.string().nullable(),
  engel: z.string().nullable(),
  // 4309: derinlik ağacın tamamının en derin katıdır (alt parçasız ürün 0; ileti varken null). seviye uygulanan sınırdır: istenmediyse ya da
  // derinlikten küçük değilse (hiçbir parça kesilmez) null.
  derinlik: z.number().int().min(0).nullable(),
  seviye: z.number().int().min(1).nullable(),
  dugumler: z.array(z.object({
    dugum: DUGUM_YOLU,
    // Emirdeki dal adı ("K1.2"); kök null.
    dal: z.string().nullable(),
    katman: z.number().int().min(0),
    malzeme: urunOzeti,
    revizyon: revizyonBaglantisi,
    // Kökün 1 adedi için düğümden kaç adet.
    kokBasina: ondalikMetinSemasi,
    // Düğümün ürününü tüketen adım (kökte null): üst düğüm ve o adımın rotadaki ile emirdeki numarası.
    tuketen: z.object({ dugum: DUGUM_YOLU, dal: z.string().nullable(), kaynakOpNo: KIMLIK, emirOpNo: KIMLIK }).nullable(),
    adimlar: z.array(z.object({
      kaynakOpNo: KIMLIK, emirOpNo: KIMLIK, ad: z.string(),
      // Adımın yeri: istasyon adı, istasyonsuz kaynağın adı ya da fason firması; atanmamışsa null.
      yer: z.string().nullable(),
      // 2557: sayılar emir açılış kuralıyladır (uretim-emirleri malzemeIhtiyaci). Adet adıma giren parçadır: dal çarpanı ve adımla
      // ardıllarının fire payı dahil; çıkan, adımın kendi firesinden sonra kalan sağlam parçadır. Emir açılamıyorsa (engel) sayılar null.
      // 2605 a: hedef emrin bu adımdaki hedef adedidir (adet x dal çarpanı, firesiz; uretim-emirleri dalBasiAdedi); ekranın ana sayısı.
      // adet fire payıyla giren parçadır (alt satır).
      hedef: onizlemeMiktari.nullable(),
      adet: onizlemeMiktari.nullable(),
      cikanAdet: onizlemeMiktari.nullable(),
      // Son adımın çıktısı düğümün ürünüdür (kökte mamul, alt düğümde tüketen adıma girer); ötekiler ara haldir.
      cikti: z.enum(['ara-hal', 'urun']),
      // Ara halde statülü kart ve stoğu (2610 a); ürün adımında ve çıktısı çözülemeyen adımda null.
      araHal: araHalSemasi.nullable(),
      // Girenler rotadaki bileşenlerdir; altDugum dolu olan alt düğümün ürünüdür, stoktan gelmez. miktar ve fireYuzde rotadaki gibi bir adet içindir.
      // kesildi: rotası olan alt parça seviye sınırı yüzünden açılmadı; tek kalem girdi olarak stoktan gelir (rotasız bileşende false).
      girenler: z.array(z.object({
        malzeme: urunOzeti, altDugum: DUGUM_YOLU.nullable(), kesildi: z.boolean(), miktar: ondalikMetinSemasi, fireYuzde: ondalikMetinSemasi,
        toplam: onizlemeMiktari.nullable(),
      })),
      yanUrunler: z.array(z.object({ malzeme: urunOzeti, miktar: ondalikMetinSemasi, toplam: onizlemeMiktari.nullable() })),
      // 3960: rotada adıma girilen ayrıntı (patlamış rota tablosu). Rota revizyonu ayrıntısındaki adımla aynı alanlar; teorik süre sipariş
      // miktarında düğümün adedi içindir. Şartname yalnız bağdır (kod, ad); değerler adım ekranındadır. Adım rotada bulunamazsa null.
      ayrinti: adimSemasi.pick({
        operasyonTipi: true, hazirlikDk: true, ayarSuresiDk: true, birimSureDk: true, islemSuresiDk: true, degisimSuresiDk: true, teorikSureDk: true,
        terminGun: true, firePayiYuzde: true, cevrimdeParca: true, kontrolTuru: true, kontrolDisi: true, muayene: true, ilkParca: true, ekipman: true, talimat: true,
      }).extend({ sartnameler: z.array(z.object({ id: KIMLIK, kod: z.string(), ad: z.string() })) }).nullable(),
    })),
  })),
  // Stoktan gelen girenlerin malzeme başına toplamı (açılan alt düğüm ürünleri hariç, seviye sınırıyla kesilen parçalar dahil); engelde ya da
  // ileti varken boş.
  hammaddeToplami: z.array(z.object({ malzeme: urunOzeti, toplam: onizlemeMiktari })),
});
export type PatlatmaOnizlemeCevabi = z.output<typeof patlatmaOnizlemeCevabi>;
export type AraHal = z.output<typeof araHalSemasi>;
export type EmreKopyalaGovdesi = z.input<typeof emreKopyalaGovdesi>;

// Emir listesi (teslimdeki "Rev N akışta aç" ve "rota değişti"): emir kaynak revizyonun kimliğini taşır; harf ve yürürlük rotada.
export const revizyonKunyeSorgusu = z.object({
  idler: z.string().regex(/^\d{1,10}(,\d{1,10}){0,199}$/, 'Revizyon kimlikleri virgülle ayrılmış sayılar olmalı.')
    .transform((t) => [...new Set(t.split(',').map(Number))]).pipe(z.array(KIMLIK)),
});
export const revizyonKunyeleriCevabi = z.object({
  revizyonlar: z.array(z.object({ id: KIMLIK, harf: z.string(), malzemeId: KIMLIK, yururlukteId: KIMLIK.nullable() })),
});
export const emirParametresi = z.object({ id: yolKimligi });
// "Emirlere uygula (yürürlükteki rota)": başlamamış iş emirleri yürürlükteki revizyondan yenilenir, başlamış olanlar korunur.
// uyari: kullanıcının sonradan bakması gereken iş (yalnız çok katmanlı emirde).
export const emreUygulaCevabi = z.object({ degisenler: z.array(z.string()), uyari: z.string().nullable().optional(), kaynakRevizyon: z.object({ id: KIMLIK, harf: z.string() }) });
// 5693: çok katmanlı emirde pencerenin okuduğu emir sürümü ve rota özeti geri gelir; arada değiştiyse uygulanmaz.
export const emreUygulaGovdesi = z.object({ surum: z.number().int().positive().optional(), ozet: z.string().max(4000).optional() }).optional();
export type EmreUygulaGovdesi = z.output<typeof emreUygulaGovdesi>;
// Çok katmanlı emrin yürürlükteki rotalarla farkı. parcalar yalnız emirdeki (ya da emre girecek) parçalardır; kök ürün de listededir.
export const YENI_ROTA_HALLERI = ['guncel', 'uygulanabilir', 'engelli'] as const;
export const PARCA_DEGISIMLERI = ['degisti', 'yeni', 'cikacak', 'yeri'] as const;
export const PARCA_YERLERI = ['tasinir', 'girer', 'cikar'] as const;
export const yeniRotaCevabi = z.object({
  cokKatmanli: z.boolean(),
  hal: z.enum(YENI_ROTA_HALLERI),
  neden: z.string().nullable(),
  parcalar: z.array(z.object({
    malzemeId: KIMLIK, kod: z.string().nullable(), ad: z.string().nullable(), eskiHarf: z.string().nullable(), yeniHarf: z.string().nullable(), degisim: z.enum(PARCA_DEGISIMLERI),
    // Emirde kalan parçanın montajdaki yeri: başka üst parçaya geçer, bir yere daha girer ya da bir yerden çıkar. Rotası değişmiyorsa degisim 'yeri'dir.
    yer: z.enum(PARCA_YERLERI).nullable(),
    // Yalnız emre yeni giren parçada: üretime girecek, ama rafta bu kadar serbest var.
    serbestStok: z.number().nullable(),
  })),
  // Emirde elle verilmiş, rotada da değiştiği için rotadakiyle değişecek değerler; adım başına bir satır.
  ezilen: z.array(z.string()),
  surum: z.number().int().nullable(),
  ozet: z.string().nullable(),
});
export type YeniRotaCevabi = z.output<typeof yeniRotaCevabi>;
export type RevizyonKunyeleriCevabi = z.output<typeof revizyonKunyeleriCevabi>;
export type EmreUygulaCevabi = z.output<typeof emreUygulaCevabi>;
export type EmreKopyalaCevabi = z.output<typeof emreKopyalaCevabi>;

// Malzeme seçici: kartlar malzemeler modülündedir; rota onun arama fonksiyonunu çağırır (metin kod, ad ya da kart no).
export const malzemeAraSorgusu = z.object({
  metin: z.string().trim().max(60).optional().transform((m) => (m ? m : null)),
  tur: z.string().regex(/^[a-z,]*$/).optional().transform((t) => (t ? t.split(',').filter(Boolean) : [])),
  hepsi: z.enum(['true', 'false']).optional().transform((h) => h === 'true'),
  sayfa: z.coerce.number<number>().int().min(1).max(10_000).prefault(1),
});
export const malzemeAraCevabi = z.object({ satirlar: z.array(urunOzeti), toplam: z.number().int(), sayfaBoyu: z.number().int() });
export type MalzemeAraCevabi = z.output<typeof malzemeAraCevabi>;

/* ---------------- işlem şartnamesi (971 a) ---------------- */

// Kaplama, boya, ısıl işlem gibi işlemlerin ortak şartları: rota adımı şartname seçer, emir açılınca yürürlükteki sürüm emre sabitlenir.
export const SARTNAME_KAPSAMLARI = ['ic', 'fason', 'ikisi'] as const;
export const SARTNAME_KAYNAKLARI = ['varsayilan', 'firma', 'musteri'] as const;
export const SARTNAME_SURUM_DURUMLARI = ['taslak', 'yururlukte', 'eski'] as const;
export const PARAMETRE_TURLERI = ['sayi', 'aralik', 'secim', 'coklu', 'metin', 'evet'] as const;
export const ATIF_ROLLERI = ['yontem', 'kabul', 'test', 'olcum', 'malzeme', 'gosterim'] as const;
export const AZAMI_PARAMETRE = 40;
export const AZAMI_ATIF = 30;
export const AZAMI_SECENEK = 30;
export const AZAMI_BELGE = 20;
export const AZAMI_ADIM_SARTNAMESI = 5;
export const AZAMI_METIN_DEGERI = 200;
export const AZAMI_SAYI_DEGERI = 1_000_000_000;

export type SartnameKapsami = (typeof SARTNAME_KAPSAMLARI)[number];
export type ParametreTuru = (typeof PARAMETRE_TURLERI)[number];

const sayiDegeri = z.number().finite().min(-AZAMI_SAYI_DEGERI).max(AZAMI_SAYI_DEGERI);
// Değerin türe uyduğunu sunucu parametrenin türüne bakarak denetler; şema yalnız biçimi sınırlar. null: değer verilmedi.
export const parametreDegeri = z.union([
  sayiDegeri, z.tuple([sayiDegeri, sayiDegeri]), z.string().max(AZAMI_METIN_DEGERI), z.array(z.string().max(80)).max(AZAMI_SECENEK), z.boolean(),
]).nullable();
export type ParametreDegeri = z.output<typeof parametreDegeri>;
export const parametreDegerleri = z.record(z.string().regex(/^[a-z][a-zA-Z0-9]{0,39}$/), parametreDegeri)
  .refine((d) => Object.keys(d).length <= AZAMI_PARAMETRE, `En çok ${AZAMI_PARAMETRE} değer.`);
export type ParametreDegerleri = z.output<typeof parametreDegerleri>;

const bosMetin = (azami: number) => z.string().trim().max(azami).nullable().transform((m) => (m === '' ? null : m));

export const sartnameParametresi = z.object({ id: yolKimligi });
export const sartnameSorgusu = z.object({
  idler: z.string().regex(/^\d{1,10}(,\d{1,10}){0,199}$/, 'İş emri kimlikleri virgülle ayrılmış sayılar olmalı.')
    .transform((t) => [...new Set(t.split(',').map(Number))]).pipe(z.array(KIMLIK)),
});

export const parametreGirdisi = z.object({
  anahtar: z.string().regex(/^[a-z][a-zA-Z0-9]{0,39}$/, 'Anahtar küçük harfle başlar; yalnız harf ve rakam.'),
  ad: metin(80, 'Alan adı zorunlu.'),
  tur: z.enum(PARAMETRE_TURLERI),
  birim: bosMetin(20),
  secenekler: z.array(metin(80, 'Seçenek boş olamaz.')).max(AZAMI_SECENEK).nullable(),
  varsayilan: parametreDegeri,
  ipucu: bosMetin(120),
  zorunlu: z.boolean(),
  adimdaDegisir: z.boolean(),
});
export const atifGirdisi = z.object({ standartId: KIMLIK, rol: z.enum(ATIF_ROLLERI), not: bosMetin(120) });

export const sartnameEkleGovdesi = z.object({
  kod: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9-]{1,29}$/, 'Kod 2-30 karakter: büyük harf, rakam ve tire.'),
  kategoriId: KIMLIK,
  ad: metin(120, 'Şartname adı zorunlu.'),
  kapsam: z.enum(SARTNAME_KAPSAMLARI),
  // Müşteri şartnamesinin karşılığı: firma ve belge numarası birlikte verilir; ikisi de boşsa atölyenin kendi şartnamesidir.
  musteriFirmaId: KIMLIK.nullable(),
  musteriBelgeNo: bosMetin(60),
});
export const sartnameKopyalaGovdesi = sartnameEkleGovdesi.omit({ kategoriId: true, kapsam: true });
export const sartnameKunyeGovdesi = z.object({ surum: KIMLIK, ad: metin(120, 'Şartname adı zorunlu.'), kategoriId: KIMLIK });
export const sartnameTaslakGovdesi = z.object({
  surum: KIMLIK,
  parametreler: z.array(parametreGirdisi).max(AZAMI_PARAMETRE),
  atiflar: z.array(atifGirdisi).max(AZAMI_ATIF),
  istenenBelgeler: z.array(metin(120, 'Belge adı boş olamaz.')).max(AZAMI_BELGE),
  terminalNotu: bosMetin(1000),
  degisiklikNotu: bosMetin(500),
});
export const standartEkleGovdesi = z.object({ numara: metin(60, 'Standart numarası zorunlu.'), kisaAciklama: metin(200, 'Kısa açıklama zorunlu.') });
// Adımın şartnameleri bütün olarak yazılır; sıra dizideki sıradır. Değeri yalnız "adımda değişir" alanlar alır.
export const adimSartnameleriGovdesi = z.object({
  surum: KIMLIK,
  opNo: KIMLIK,
  sartnameler: z.array(z.object({ sartnameId: KIMLIK, degerler: parametreDegerleri })).max(AZAMI_ADIM_SARTNAMESI),
});

// Adımın ekipman listesi (2893-4 a) şartname listesi gibi OP numarasıyla bütün olarak yazılır; yalnız taslakta.
export const adimEkipmaniGovdesi = z.object({ surum: KIMLIK, opNo: KIMLIK, ekipman: z.array(ekipmanGirdisi).max(AZAMI_EKIPMAN) });
export type AdimEkipmaniGovdesi = z.output<typeof adimEkipmaniGovdesi>;
// Adımda seçilebilen ölçü aleti türleri (kalibrasyonun açık türleri); rota yazan rol kalibrasyon sayfasını görmeyebilir.
// 3199: Kaynaklar > İkincil kaynaklar'daki "Kullanan adım" sütunu: yürürlükteki ve açık revizyonlarda kartı isteyen adım sayısı.
export const aparatKullanimiCevabi = z.object({ kullanim: z.array(z.object({ malzemeId: KIMLIK, adim: z.number().int() })) });
export type AparatKullanimiCevabi = z.output<typeof aparatKullanimiCevabi>;
export const olcuAletiTurleriCevabi = z.object({ turler: z.array(z.object({ id: KIMLIK, ad: z.string() })) });
export type OlcuAletiTurleriCevabi = z.output<typeof olcuAletiTurleriCevabi>;

const parametreSemasi = parametreGirdisi.extend({ sira: KIMLIK, birim: z.string().nullable(), ipucu: z.string().nullable(), ad: z.string(), secenekler: z.array(z.string()).nullable() });
const standartSemasi = z.object({ id: KIMLIK, numara: z.string(), kisaAciklama: z.string() });
const atifSemasi = z.object({ sira: KIMLIK, standart: standartSemasi, rol: z.enum(ATIF_ROLLERI), not: z.string().nullable() });
export const sartnameSurumuSemasi = z.object({
  id: KIMLIK, surumNo: KIMLIK, durum: z.enum(SARTNAME_SURUM_DURUMLARI),
  istenenBelgeler: z.array(z.string()), terminalNotu: z.string().nullable(), degisiklikNotu: z.string().nullable(),
  acan: adliKayit.nullable(), acilma: zaman, yayinlayan: adliKayit.nullable(), yayin: zaman.nullable(),
  parametreler: z.array(parametreSemasi), atiflar: z.array(atifSemasi),
});
export const sartnameOzeti = z.object({
  id: KIMLIK, kod: z.string(), ad: z.string(), kategoriId: KIMLIK, kapsam: z.enum(SARTNAME_KAPSAMLARI), kaynak: z.enum(SARTNAME_KAYNAKLARI),
  musteriFirma: adliKayit.nullable(), musteriBelgeNo: z.string().nullable(), aktif: z.boolean(), surum: KIMLIK,
  yururlukteSurumNo: KIMLIK.nullable(), taslakSurumNo: KIMLIK.nullable(),
  // Onaya gönderilmiş, onaylı ya da yürürlükteki revizyonlarda şartnameyi kullanan adım sayısı.
  kullanim: z.number().int().nonnegative(),
});
export const kategoriSemasi = z.object({ id: KIMLIK, kod: z.string(), ad: z.string(), sira: KIMLIK });
export const sartnamelerCevabi = z.object({
  kategoriler: z.array(kategoriSemasi), standartlar: z.array(standartSemasi), sartnameler: z.array(sartnameOzeti),
});
export const sartnameCevabi = z.object({ sartname: sartnameOzeti.extend({ surumler: z.array(sartnameSurumuSemasi) }) });
export const standartCevabi = z.object({ standart: standartSemasi });

// Revizyondaki adım şartnameleri: seçilen şartname, adımın değerleri ve yürürlükteki sürüm (yoksa null; yayınlanmamış şartname emre geçmez).
export const revizyonSartnameleriCevabi = z.object({
  adimlar: z.array(z.object({
    opNo: KIMLIK,
    sartnameler: z.array(z.object({
      sira: KIMLIK, sartname: sartnameOzeti, degerler: parametreDegerleri, yururlukte: sartnameSurumuSemasi.nullable(),
      // Emir açılırken boş kalacak zorunlu alanların adları ve kapsam uyuşmazlığı; onaya göndermede ve emirde reddedilir.
      eksikler: z.array(z.string()), kapsamUyumsuz: z.boolean(),
    })),
  })),
});

// Emre sabitlenen şartnameler: terminal (iç adım) ve fason iş emri belgesi okur.
export const isEmriSartnamesiSemasi = z.object({
  sira: KIMLIK, sartname: z.object({ id: KIMLIK, kod: z.string(), ad: z.string() }), surum: sartnameSurumuSemasi, degerler: parametreDegerleri,
  sabitleyen: adliKayit, sabitlenme: zaman,
});
export const isEmriSartnameleriCevabi = z.object({
  isEmirleri: z.array(z.object({ isEmriId: KIMLIK, sartnameler: z.array(isEmriSartnamesiSemasi) })),
});

export type SartnameEkleGovdesi = z.input<typeof sartnameEkleGovdesi>;
export type SartnameKopyalaGovdesi = z.input<typeof sartnameKopyalaGovdesi>;
export type SartnameKunyeGovdesi = z.input<typeof sartnameKunyeGovdesi>;
export type SartnameTaslakGovdesi = z.input<typeof sartnameTaslakGovdesi>;
export type SartnameTaslakGovdesiCikti = z.output<typeof sartnameTaslakGovdesi>;
export type StandartEkleGovdesi = z.input<typeof standartEkleGovdesi>;
export type AdimSartnameleriGovdesi = z.input<typeof adimSartnameleriGovdesi>;
export type ParametreGirdisi = z.output<typeof parametreGirdisi>;
export type AtifGirdisi = z.output<typeof atifGirdisi>;
export type SartnameParametresiSatiri = z.output<typeof parametreSemasi>;
export type SartnameSurumu = z.output<typeof sartnameSurumuSemasi>;
export type SartnameOzeti = z.output<typeof sartnameOzeti>;
export type SartnamelerCevabi = z.output<typeof sartnamelerCevabi>;
export type SartnameCevabi = z.output<typeof sartnameCevabi>;
export type StandartCevabi = z.output<typeof standartCevabi>;
export type RevizyonSartnameleriCevabi = z.output<typeof revizyonSartnameleriCevabi>;
export type IsEmriSartnamesi = z.output<typeof isEmriSartnamesiSemasi>;
export type IsEmriSartnameleriCevabi = z.output<typeof isEmriSartnameleriCevabi>;

/* ---------------- talimat şablonunun 3B hareketi (3646) ---------------- */

export const SAHNE_YONLERI = ['+X', '-X', '+Y', '-Y', '+Z', '-Z'] as const;
export type SahneYonu = (typeof SAHNE_YONLERI)[number];
export const SAHNE_SINIRI = { adim: 100, parca: 100, parcaNo: 9999, mesafeMm: 2000, sureSnAlt: 0.3, sureSnUst: 10 } as const;
// Şablon adımının hareketi ürün modelinden bağımsızdır: parça ağ sırası modele özgü olduğu için şablona yazılmaz, yalnız kaç parça girdiği
// (ipucu) tutulur. Kamera da modelin ölçüsüne bağlı olduğu için şablonda yoktur. Talimata kopyalanınca stüdyo bu hareketi adıma uygular.
export const sablonSahneHareketiSemasi = z.object({
  yon: z.enum(SAHNE_YONLERI),
  mesafeMm: z.number().min(0).max(SAHNE_SINIRI.mesafeMm),
  sureSn: z.number().min(SAHNE_SINIRI.sureSnAlt).max(SAHNE_SINIRI.sureSnUst),
  sirali: z.boolean(),
  parcaSayisi: z.number().int().min(0).max(SAHNE_SINIRI.parca),
}).strict();
export type SablonSahneHareketi = z.output<typeof sablonSahneHareketiSemasi>;
// Boş olabilir: hareketi olmayan adım null taşır. Gönderilmezse null sayılır; ekran kaydederken şablonun mevcut hareketlerini geri göndermelidir.
const sablonAdimlari = z.array(talimatAdimiGirdisi.extend({ sahneHareketi: sablonSahneHareketiSemasi.nullable().prefault(null) }))
  .min(1, 'En az bir adım gerekir.').max(AZAMI_TALIMAT_ADIMI);

/* ---------------- talimat şablonu (989 a) ---------------- */

// Şablon kütüphanedir: "şablondan başla" adımları talimata kopyalar, bağ kurmaz; şablon sonra değişse ürün talimatı değişmez.
export const talimatSablonParametresi = z.object({ id: yolKimligi });
const talimatSablonKodu = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9-]{1,29}$/, 'Kod 2-30 karakter: büyük harf, rakam ve tire.');
// 3249 b: şablon operasyon tipine bağlanabilir; "emre gelir" açıksa rota adımının tipi tutuyor ve adımın kendi talimatı yoksa emir açılırken
// hazırlık listesine kopyalanır. Tip başına en çok bir şablon emre gelir. Gönderilmeyen alan değişmez (eski istemci tipi silmesin).
const sablonOperasyonAlanlari = { operasyonTipiId: KIMLIK.nullable().optional(), emreGelir: z.boolean().optional() };
export const talimatSablonEkleGovdesi = z.object({
  kod: talimatSablonKodu, ad: metin(120, 'Şablon adı zorunlu.'), sartnameId: KIMLIK.nullable(), adimlar: sablonAdimlari, ...sablonOperasyonAlanlari,
});
export const talimatSablonKaydetGovdesi = z.object({
  surum: KIMLIK, ad: metin(120, 'Şablon adı zorunlu.'), sartnameId: KIMLIK.nullable(), adimlar: sablonAdimlari, ...sablonOperasyonAlanlari,
});
export const talimatSablonDurumGovdesi = z.object({ surum: KIMLIK, aktif: z.boolean() });
const talimatSablonOzeti = z.object({
  id: KIMLIK, kod: z.string(), ad: z.string(), sartname: z.object({ id: KIMLIK, kod: z.string(), ad: z.string() }).nullable(),
  aktif: z.boolean(), surum: KIMLIK, adimSayisi: z.number().int().nonnegative(),
  // Listede gösterilir (1180 a): kontrol noktalı adım, resim ve video sayısı.
  kontrolSayisi: z.number().int().nonnegative(), resimSayisi: z.number().int().nonnegative(), videoSayisi: z.number().int().nonnegative(),
  operasyonTipi: z.object({ id: KIMLIK, kod: z.string(), ad: z.string() }).nullable(), emreGelir: z.boolean(),
});
export const talimatSablonlariCevabi = z.object({ sablonlar: z.array(talimatSablonOzeti) });
export const talimatSablonuCevabi = z.object({ sablon: talimatSablonOzeti.extend({ adimlar: z.array(talimatAdimiSemasi.extend({ sahneHareketi: sablonSahneHareketiSemasi.nullable() })) }) });
// Şablonun kopyaları (2588 a): kökeni bu şablon olan talimat sürümleri ve taslaklar. geride: kopyalandığı şablon sürümü güncelden eski;
// gecerli: sürüm OP'nin son yayınıdır (taslakta false). Kopya şablona bağlı değildir; liste yalnız "nerede kullanıldı" bilgisidir.
export const talimatSablonKopyalariCevabi = z.object({
  sablon: z.object({ id: KIMLIK, kod: z.string(), ad: z.string(), surum: KIMLIK }),
  kopyalar: z.array(z.object({
    urun: urunOzeti, opNo: KIMLIK, talimatSurumu: KIMLIK.nullable(), taslak: z.boolean(), sablonSurumu: KIMLIK, geride: z.boolean(), gecerli: z.boolean(),
  })),
});

export type KontrolNoktasi = z.output<typeof kontrolSemasi>;
export type TalimatAdimiGirdisi = z.input<typeof talimatAdimiGirdisi>;
export type TalimatAdimi = z.output<typeof talimatAdimiSemasi>;
export type TalimatMedyasi = z.output<typeof medyaSemasi>;
export type AdimliTalimatYazGovdesi = z.input<typeof adimliTalimatYazGovdesi>;
export type TalimatTaslakKaydetGovdesi = z.input<typeof talimatTaslakKaydetGovdesi>;
export type TalimatSablonKopyalariCevabi = z.output<typeof talimatSablonKopyalariCevabi>;
export type TalimatTaslakKomutGovdesi = z.input<typeof talimatTaslakKomutGovdesi>;
export type TalimatSablonEkleGovdesi = z.input<typeof talimatSablonEkleGovdesi>;
export type TalimatSablonKaydetGovdesi = z.input<typeof talimatSablonKaydetGovdesi>;
export type TalimatSablonlariCevabi = z.output<typeof talimatSablonlariCevabi>;
export type TalimatSablonuCevabi = z.output<typeof talimatSablonuCevabi>;

/* ---------------- ek adımın şartnamesi (1034) ---------------- */

// Planlama hatalı parçanın rework adımını (ya da kola koyduğu tamir veya ek adımı) doldurunca şartnamesini seçer. Liste bütün olarak
// yazılır; boş liste sabitleri kaldırır. surum emrin sürümüdür (komut emri değiştirmez).
export const ekAdimSartnameParametresi = z.object({ emirId: yolKimligi, isEmriId: yolKimligi });
export const ekAdimSartnameleriGovdesi = z.object({
  surum: KIMLIK,
  sartnameler: z.array(z.object({ sartnameId: KIMLIK, degerler: parametreDegerleri })).max(AZAMI_ADIM_SARTNAMESI),
}).strict();
export type EkAdimSartnameleriGovdesi = z.input<typeof ekAdimSartnameleriGovdesi>;

// Rota bileşeninde hammadde önerisi (1709): ürünün yayındaki en yeni 3B modelinin analizinden, sığan en küçük stok kartları (en az
// talaş önce, en çok ONERI_SAYISI). Model yoksa model null ve neden 'model-yok'; öneri yoksa nedeni geometri'nin nedenidir.
export const HAM_ONERI_SAYISI = 3;
export const hamOnerisiCevabi = z.object({
  // 2138-2: revKodu gösterilen revizyon kodu (modelin kodu, yoksa kartın revizyonu); harf merkezin iç sırasıdır, gösterilmez.
  model: z.object({ belgeAdi: z.string(), harf: z.string(), revKodu: z.string().nullable().optional() }).nullable(),
  payMm: z.number().nullable(),
  // Önerilerin kesimBoyuMm'sindeki kesme payı; çubuktan çıkan parça sayısında son parçanın kesimi düşmez.
  kesmeMm: z.number().nullable(),
  oneriler: z.array(hamStokOnerisi).max(HAM_ONERI_SAYISI),
  neden: z.enum(['model-yok', ...HAM_STOK_NEDENLERI]).nullable(),
});
export type HamOnerisiCevabi = z.output<typeof hamOnerisiCevabi>;

/* ---------------- talimatın 3B sahnesi (3209 a) ---------------- */
// Sahne yayınlanmış talimat sürümüne bağlıdır; her adımda giren parçalar (model okumasındaki ağ sırası), yön, mesafe, süre ve
// kamera. Yalnız eklenir: düzeltme aynı talimat sürümünün yeni sahne sürümüdür. Sınırlar RT-90..RT-94.
// SAHNE_YONLERI ve SAHNE_SINIRI talimat şablonu bölümünün üstünde tanımlıdır (şablon adımı hareketi de kullanır).
const sahneKamerasi = z.object({
  yatay: z.number().min(-7).max(7), dikey: z.number().min(-0.2).max(1.5), uzaklik: z.number().min(10).max(50000),
}).strict();
// 3846: parça başına kayma. Listede olan parça yön ve mesafe yerine kendi vektörüyle (CAD ekseni, mm) girer; olmayan yön ve mesafeyle.
// Yalnız adımın parçaları yazılır (RT-91 ile sunucuda denetlenir). Alan yoksa bugünkü tek yönlü hareket aynen geçerlidir.
const sahneKaymasi = z.object({
  parca: z.number().int().min(0).max(SAHNE_SINIRI.parcaNo),
  x: z.number().min(-SAHNE_SINIRI.mesafeMm).max(SAHNE_SINIRI.mesafeMm),
  y: z.number().min(-SAHNE_SINIRI.mesafeMm).max(SAHNE_SINIRI.mesafeMm),
  z: z.number().min(-SAHNE_SINIRI.mesafeMm).max(SAHNE_SINIRI.mesafeMm),
}).strict();
export const sahneHareketiSemasi = z.object({
  parcalar: z.array(z.number().int().min(0).max(SAHNE_SINIRI.parcaNo)).max(SAHNE_SINIRI.parca),
  kaymalar: z.array(sahneKaymasi).max(SAHNE_SINIRI.parca).optional(),
  yon: z.enum(SAHNE_YONLERI),
  mesafeMm: z.number().min(0).max(SAHNE_SINIRI.mesafeMm),
  sureSn: z.number().min(SAHNE_SINIRI.sureSnAlt).max(SAHNE_SINIRI.sureSnUst),
  sirali: z.boolean(),
  kamera: sahneKamerasi.nullable(),
}).strict();
export const sahneAdimiSemasi = z.object({ sira: KIMLIK, hareket: sahneHareketiSemasi }).strict();
// Taslağın sahnesi (3846 1b): adımlar taslak adımlarının sırasına bağlıdır; model yayındaki 3B model revizyonudur.
export const taslakSahnesiSemasi = z.object({ modelRevizyonId: KIMLIK, adimlar: z.array(sahneAdimiSemasi).max(SAHNE_SINIRI.adim) }).strict();
export type TaslakSahnesi = z.infer<typeof taslakSahnesiSemasi>;
export const talimatSahnesiKaydetGovdesi = z.object({
  opNo: KIMLIK, ...REVIZYON_SECIMI, talimatSurum: KIMLIK, okunanSahneSurum: KIMLIK.nullable(), modelRevizyonId: KIMLIK,
  adimlar: z.array(sahneAdimiSemasi).max(SAHNE_SINIRI.adim),
}).strict();
const talimatSahnesiSemasi = z.object({
  talimatSurum: KIMLIK, sahneSurum: KIMLIK, modelRevizyonId: KIMLIK, adimlar: z.array(sahneAdimiSemasi), yazan: adliKayit, yazma: zaman,
});
// Her talimat sürümünün en son sahnesi, talimat sürümüne göre azalan.
export const talimatSahneleriCevabi = z.object({ sahneler: z.array(talimatSahnesiSemasi) });
export type SahneHareketi = z.output<typeof sahneHareketiSemasi>;
export type SahneAdimi = z.output<typeof sahneAdimiSemasi>;
export type SahneKaymasi = z.output<typeof sahneKaymasi>;
export type TalimatSahnesi = z.output<typeof talimatSahnesiSemasi>;
export type TalimatSahneleriCevabi = z.output<typeof talimatSahneleriCevabi>;
export type TalimatSahnesiKaydetGovdesi = z.input<typeof talimatSahnesiKaydetGovdesi>;

// Terminalin 3B montaj sahnesi (3209 a, 3213): işin sabitlenen talimat sürümünün en son sahnesi; sahne yoksa null.
export const isEmriSahneParametresi = z.object({ isEmriId: yolKimligi });
export const isEmriSahnesiCevabi = z.object({ sahne: talimatSahnesiSemasi.nullable() });
export type IsEmriSahnesiCevabi = z.output<typeof isEmriSahnesiCevabi>;

// 4633: terminalde talimat maddesinin resim ve videosu. Liste işin sabitlenen talimat sürümündendir; eşleme sunucuda, madde kimliğiyle.
// Dosya yalnız bu işin medyası olarak okunur (başka ürünün özeti 404).
export const isEmriTalimatMedyasiCevabi = z.object({ adimlar: z.array(z.object({ adimId: KIMLIK, medya: z.array(medyaSemasi) })) });
export const isEmriMedyaParametresi = z.object({ isEmriId: yolKimligi, ozet: z.string().regex(/^[0-9a-f]{64}$/) });
export type IsEmriTalimatMedyasiCevabi = z.output<typeof isEmriTalimatMedyasiCevabi>;
