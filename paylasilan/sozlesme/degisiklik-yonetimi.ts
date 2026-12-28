import { z } from 'zod';
import { listeCevapSemasi, listeSorguAlanlari, sayfaSorguAlanlari } from '../liste.ts';
import { ondalikMetinSemasi } from '../ondalik.ts';
import { surumSemasi } from '../surum.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';
import {
  ACILIYETLER, BELGE_SATIR_TURLERI, BELGE_UYUM_HALLERI, CEVAPLAR, DEGISIKLIK_SUZGECLERI, EMIR_DURUMLARI, ETKI_DEGERLERI, ETKI_NOTU_ILETISI, FAI_DURUMLARI, FAI_TURLERI, GECMIS_OLAYLARI, GOREV_ISLEMLERI, GOREV_KAPSAMLARI, HAT_ASAMALARI, IPLIK_HALLERI, IPLIK_KATMANLARI, KAPANIS_KOSULLARI, ECN_ADIMLARI, GEREKCEYLE_KAPANIS_ILETISI, ECN_BOLUMLERI, ECN_TEYIT_HALLERI,
  KARAR_HEDEFLERI, KARAR_KODLARI, KARAR_MODLARI, KILIT_KAYNAKLARI, KOSUL_HALLERI, KURUL_BIRIMLERI, KURUL_HAKLARI, KURUL_HALLERI, KURUL_KARARLARI, LISTE_KAPSAMLARI, OGE_TURLERI, OLAY_ILGILILERI, OLAY_TURLERI, PARCA_HALLERI, SERI_DURUMLARI,
  HEDEF_DURUMLARI, SINIFLAR, STOK_HALLERI, TALEP_DURUMLARI, TASARIM_OTORITELERI, UYUM_HALLERI, YAYINI_IZLENEN_OGELER,
  YURURLUK_KAYDI_HALLERI, YURURLUK_KIPLERI, YURURLUK_TURLERI, YURURLUK_UYARI_NEDENI,
} from './degisiklik-yonetimi-sabitleri.ts';
import { kayitIziSemasi } from '../kayit-izi.ts';

export * from './degisiklik-yonetimi-sabitleri.ts';

// Değişiklik yönetimi (1120 a): talep (ECR), değişiklik emri (ECO), geçerlilik, karar (disposition), ilk parça şartı ve geçmiş bu modülündür.
// Parça, çizim revizyonu, rota revizyonu, emir, stok ve seri sahibi modüllerde kalır; burada yalnız kimlikleriyle bağlanır (1121 a).
// Kararın sahadaki uygulaması sahibi modülün yoluyla yapılır (1123 a): stokta hurda ve karantina bağlı uygunsuzluk açar (5411); emir yenileme ve
// rework Aşama 2'dedir.
//
// Uçlar (P1 yazar). Yetki sütunu `degisiklik-yonetimi.<ad>` işlemidir (1126 a); okuma `biri` ile bu işlemlerden herhangi biri ister:
//   GET  /degisiklik-yonetimi/gorevlerim                       gorevlerimSorgusu -> gorevlerimCevabi
//   GET  /degisiklik-yonetimi/talepler                         taleplerSorgusu -> talepListeCevabi
//   GET  /degisiklik-yonetimi/talepler/:id                     talepCevabi
//   GET  /degisiklik-yonetimi/parca-adaylari                   talep-ac         parcaAdaylariSorgusu -> parcaAdaylariCevabi
//   POST /degisiklik-yonetimi/talepler/ac                      talep-ac         talepAcGovdesi
//   POST /degisiklik-yonetimi/talepler/:id/siniflandir         siniflandir      siniflandirGovdesi
//   POST /degisiklik-yonetimi/talepler/:id/etki-analizi        siniflandir      etkiAnaliziGovdesi
//   POST /degisiklik-yonetimi/talepler/:id/ccb                 ccb-<birim>      ccbGovdesi (ccb-karar: yetkilisi olmayan birim adına)
//   GET  /degisiklik-yonetimi/yururluk-kayitlari               yururlukKayitlariSorgusu -> yururlukKayitlariCevabi
//   GET  /degisiklik-yonetimi/yururluk-kayitlari/:id           yururlukKaydiCevabi
//   POST /degisiklik-yonetimi/yururluk-kayitlari/:id/imza      ccb-<birim>     ccbGovdesi (talep kuruluyla aynı kural)
//   POST /degisiklik-yonetimi/yururluk-kayitlari/:id/kabul     yayinla          yururlukKabulGovdesi (reddedilen revizyonu gerekçeyle)
//   POST /degisiklik-yonetimi/talepler/:id/musteri-onayi       musteri-onayi    musteriOnayiGovdesi
//   POST /degisiklik-yonetimi/talepler/:id/emir-ac             emir-ac          surumGovdesi -> emirCevabi
//   GET  /degisiklik-yonetimi/degisiklikler                    degisikliklerSorgusu -> degisiklikListeCevabi
//   GET  /degisiklik-yonetimi/etki-onizleme                    etkiOnizlemeSorgusu -> etkiOnizlemeCevabi
//   GET  /degisiklik-yonetimi/oge-adaylari/:malzemeId          ogeAdaylariCevabi
//   GET  /degisiklik-yonetimi/parca-revizyonlari/:malzemeId    parcaRevizyonlariCevabi
//   POST /degisiklik-yonetimi/parca-revizyonlari/:malzemeId/ilk-kilit  konfigurasyon-kilitle -> parcaRevizyonlariCevabi
//   GET  /degisiklik-yonetimi/emirler                          emirlerSorgusu -> emirListeCevabi
//   GET  /degisiklik-yonetimi/emirler/:id                      emirCevabi
//   POST /degisiklik-yonetimi/emirler/:id/taslak-ac            revizyon-hazirla surumGovdesi
//   POST /degisiklik-yonetimi/emirler/:id/kalem-kaydet         revizyon-hazirla kalemKaydetGovdesi
//   POST /degisiklik-yonetimi/emirler/:id/yayina-gonder        revizyon-hazirla surumGovdesi
//   POST /degisiklik-yonetimi/emirler/:id/geri-gonder          yayinla          geriGonderGovdesi
//   POST /degisiklik-yonetimi/emirler/:id/yayinla              yayinla          yayinlaGovdesi
//   POST /degisiklik-yonetimi/emirler/:id/karar                karar-ver        kararGovdesi (MRB kararı değilse)
//   POST /degisiklik-yonetimi/emirler/:id/toplu-karar          karar-ver        surumGovdesi (yalnız MRB olmayan öneriler)
//   POST /degisiklik-yonetimi/emirler/:id/mrb-karar            mrb-karar        kararGovdesi (mrbKarariMi doğruysa)
//   POST /degisiklik-yonetimi/emirler/:id/fai-onayla           fai-onayla       faiOnayGovdesi
//   POST /degisiklik-yonetimi/emirler/:id/kapat                kapat            kapatGovdesi
//   GET  /degisiklik-yonetimi/son-urunler                      sonUrunlerCevabi
//   GET  /degisiklik-yonetimi/konfigurasyon/:malzemeId         konfigurasyonCevabi
//   GET  /degisiklik-yonetimi/seriler                          serilerSorgusu -> seriListeCevabi
//   GET  /degisiklik-yonetimi/izlenebilirlik                   izlenebilirlikSorgusu -> izlenebilirlikCevabi
//   GET  /degisiklik-yonetimi/raporlar                         raporSorgusu -> raporCevabi
//   GET  /degisiklik-yonetimi/olaylar                          olaylarSorgusu -> olayListeCevabi
// Her komut kaydın sürümünü ister; kişi ve zaman sunucudan. Talebi açan kendi talebine kurul imzası veremez (sunucuda denetlenir).

// Veritabanı tam sayısının üst sınırı; iş kuralı değildir.
const TAM_SAYI_UST = 2147483647;
const KIMLIK = z.number().int().positive().max(TAM_SAYI_UST);
const yolKimligi = z.coerce.number<number>().pipe(KIMLIK);
const metin = (azami: number, bosIleti: string) => z.string().trim().min(1, bosIleti).max(azami);
// Boş açıklama null olur.
const aciklama = z.string().trim().max(1000, 'Açıklama en çok 1000 karakter.').nullish().transform((d) => (d ? d : null));
const aramaMetni = z.string().trim().max(60).optional().transform((m) => (m === '' ? undefined : m));
const cevap = z.enum(CEVAPLAR);

export const sinif = z.enum(SINIFLAR);
export const aciliyet = z.enum(ACILIYETLER);
export const talepDurumu = z.enum(TALEP_DURUMLARI);
export const emirDurumu = z.enum(EMIR_DURUMLARI);
export const kararKodu = z.enum(KARAR_KODLARI);
export const kararModu = z.enum(KARAR_MODLARI);
export const ogeTuru = z.enum(OGE_TURLERI);

export const idParametresi = z.object({ id: yolKimligi });
const listeKapsami = z.enum(LISTE_KAPSAMLARI).prefault('acik');
export const malzemeParametresi = z.object({ malzemeId: yolKimligi });

// Komutlar.
export const surumGovdesi = z.object({ surum: surumSemasi }).strict();
export const talepAcGovdesi = z.object({
  baslik: metin(160, 'Başlık yazın.'),
  // Açanın tahmini; sınıfı proses mühendisi verir.
  onSinif: sinif.nullish().transform((s) => s ?? null),
  aciliyet,
  malzemeIdleri: z.array(KIMLIK).min(1, 'En az bir parça seçin.').max(50).refine((d) => new Set(d).size === d.length, 'Parça iki kez seçilmiş.'),
  aciklama,
}).strict();
export const siniflandirmaCevaplari = z.object({
  cizim: cevap.nullable(), fff: cevap.nullable(), proses: cevap.nullable(), sure: cevap.nullable(),
}).strict();
export const siniflandirGovdesi = z.object({ sinif, aciliyet, cevaplar: siniflandirmaCevaplari, not: aciklama, surum: surumSemasi }).strict();
// Emir, stok ve sipariş kayıttan okunur; maliyet ve teslimat etkisini analizi yapan yazar.
export const etkiAnaliziGovdesi = z.object({
  maliyetEtkisi: z.enum(ETKI_DEGERLERI, 'Maliyet etkisini seçin.'), teslimatEtkisi: z.enum(ETKI_DEGERLERI, 'Teslimat etkisini seçin.'), aciklama, surum: surumSemasi,
}).strict().refine((g) => g.aciklama !== null || (g.maliyetEtkisi !== 'var' && g.teslimatEtkisi !== 'var'), { message: ETKI_NOTU_ILETISI, path: ['aciklama'] });
// Kurul imzası (4952): birim adına. Sürüm istenmez: dört birim aynı anda imzalayabilir, biri ötekini eskitmesin.
export const ccbGovdesi = z.object({ birim: z.enum(KURUL_BIRIMLERI), karar: z.enum(KURUL_KARARLARI), aciklama }).strict();
export const geriCekGovdesi = z.object({ aciklama: metin(1000, 'Geri çekme gerekçesini yazın.'), surum: surumSemasi }).strict();
export const musteriOnayiGovdesi = z.object({ referans: metin(80, 'Müşteri onay numarasını yazın.'), aciklama, surum: surumSemasi }).strict();
// Kalem: talepteki her parça için eski ve yeni revizyon bağı. Yeni çizim ve rota revizyonu sahibi modülde taslak olarak açılır,
// burada kimliğiyle bağlanır (1121 a). Değiştirilebilirlik iki yönde de evet değilse yeni parça numarası gerekir (D sınıfında).
// Öğe (1642): eski boşsa konfigürasyona eklenir, yeni boşsa çıkar. Eski, parçanın yürürlükteki konfigürasyonunda olmalıdır.
// 3998: NC programı (3998-6-2: markalama tanımı da) aynı kimlikle sürümlenir; sürüm geçişi eski ve yeni kimlik aynı, yeniSurum dolu verilir (eski sürüm konfigürasyondan).
export const ogeGovdesi = z.object({
  tur: ogeTuru, eskiRevizyonId: KIMLIK.nullable(), yeniRevizyonId: KIMLIK.nullable(), yeniSurum: KIMLIK.nullable().optional(),
}).strict()
  .refine((o) => o.eskiRevizyonId !== null || o.yeniRevizyonId !== null, 'Öğede eski ya da yeni revizyon olmalı.')
  .refine((o) => o.yeniSurum == null || ((o.tur === 'nc-programi' || o.tur === 'markalama-tanimi') && o.yeniRevizyonId !== null), 'Sürüm yalnız NC programı ve markalama tanımı öğesinde verilir.')
  .refine((o) => o.eskiRevizyonId !== o.yeniRevizyonId || o.yeniSurum != null, 'Eski ve yeni revizyon aynı olamaz.');
// `ogeler` verilirse kalemin bütün öğe listesidir ve yeni çizim/rota alanları boş kalır; verilmezse yalnız bu iki alan çizim ve rota
// öğesini yazar, eskisi konfigürasyondan okunur.
export const kalemKaydetGovdesi = z.object({
  kalemId: KIMLIK,
  yeniCizimRevizyonuId: KIMLIK.nullable(),
  yeniRotaRevizyonuId: KIMLIK.nullable(),
  ogeler: z.array(ogeGovdesi).max(50).optional(),
  eskiYeniyeUyar: cevap.nullable(),
  yeniEskiyeUyar: cevap.nullable(),
  yeniParcaNo: z.string().trim().max(60).nullish().transform((d) => (d ? d : null)),
  yeniParcaAdi: z.string().trim().max(160).nullish().transform((d) => (d ? d : null)),
  // Tasarım sınıfında tasarım otoritesinin revizyonu (müşteri parçasında antet revizyonu, 1608 a); proseste verilmez.
  yeniParcaRevizyonu: z.string().trim().max(20).nullish().transform((d) => (d ? d : null)),
  ozet: z.string().trim().max(1000).prefault(''),
  surum: surumSemasi,
}).strict().refine((g) => g.ogeler === undefined || (g.yeniCizimRevizyonuId === null && g.yeniRotaRevizyonuId === null), {
  message: 'Öğe listesi verilince yeni çizim ve rota alanları boş kalır.', path: ['ogeler'],
});
export const geriGonderGovdesi = z.object({ aciklama: metin(1000, 'Geri gönderme gerekçesini yazın.'), surum: surumSemasi }).strict();
export const gecerlilikSemasi = z.discriminatedUnion('tur', [
  z.object({ tur: z.literal('seri'), sonUrunMalzemeId: KIMLIK, ilkSeri: z.number().int().positive().max(TAM_SAYI_UST) }).strict(),
  z.object({ tur: z.literal('tarih'), tarih: tarihSemasi }).strict(),
  z.object({ tur: z.literal('tum') }).strict(),
]);
// ecnBolumleri: bildirimin gideceği bölümler; verilmezse kalemlerden önerilen bölümler (3832). Boş liste ECN'siz yayın değildir, reddedilir.
export const yayinlaGovdesi = z.object({
  gecerlilik: gecerlilikSemasi, aciklama, surum: surumSemasi,
  ecnBolumleri: z.array(z.enum(ECN_BOLUMLERI)).min(1, 'En az bir bölüm seçin.').refine((b) => new Set(b).size === b.length, 'Bölüm yinelenemez.').optional(),
}).strict();
// Sürüm emrin sürümüdür. Sapmada müşteri ya da iç onay referansı zorunludur.
export const kararGovdesi = z.object({
  kararId: KIMLIK, kod: kararKodu,
  sapmaReferansi: z.string().trim().max(80).nullish().transform((d) => (d ? d : null)),
  aciklama, surum: surumSemasi,
}).strict().refine((g) => g.kod !== 'eskiyle_tamamla_sapma' || g.sapmaReferansi !== null, {
  message: 'Sapma için müşteri veya iç onay referansını yazın.', path: ['sapmaReferansi'],
});
export const faiOnayGovdesi = z.object({ faiId: KIMLIK, aciklama, surum: surumSemasi }).strict();
// gerekceyle: ECN teyidi eksikken ya da kanıt artık oluşamazken yöneticinin kapatması (3832, 4944 a); açıklama gerekçedir, zorunludur.
export const kapatGovdesi = z.object({ aciklama, gerekceyle: z.boolean().optional(), surum: surumSemasi }).strict()
  .refine((g) => g.gerekceyle !== true || g.aciklama !== null, { message: GEREKCEYLE_KAPANIS_ILETISI, path: ['aciklama'] });
// ECN teyidi (3832): bölüm önce okudum, sonra uyguladım der; yetki bölümün işlemidir. Sürüm istenmez: bölümler aynı anda teyit verir.
export const ecnTeyitGovdesi = z.object({ bolum: z.enum(ECN_BOLUMLERI), adim: z.enum(ECN_ADIMLARI), aciklama }).strict();

// Cevaplar. Başka modülden gelen ad ve kod alanları bağlı değilse null'dır (Aşama 1).
const kisiZamani = z.object({ kisiId: KIMLIK, kisiAdi: z.string().nullable(), zaman: zamanSemasi });
const malzemeOzeti = z.object({ malzemeId: KIMLIK, kod: z.string().nullable(), ad: z.string().nullable() });
export const gecmisSatiri = kisiZamani.extend({
  olay: z.enum(GECMIS_OLAYLARI),
  // İmzalı olayda IMZA_ANLAMLARI'ndaki metin; değilse null.
  imzaAnlami: z.string().nullable(),
  aciklama: z.string().nullable(),
  // Olayın tek satırlık özeti (ör. "Disposition: emir -> Rework emri aç").
  ozet: z.string(),
});

// Etki analizi: her bölüm sahibi modülden okunur; bağlı değilse null (bilinmiyor), boş dizi "etkilenen yok" demektir.
export const etkiEmri = z.object({
  uretimEmriId: KIMLIK, emirNo: z.string(), malzeme: malzemeOzeti, revizyon: z.string().nullable(), durum: z.string(),
  donmus: z.boolean().nullable(), seriAraligi: z.string().nullable(), adet: z.number().int().nonnegative(),
  onerilenKod: kararKodu, mod: kararModu, gerekce: z.string(),
});
export const etkiAnalizi = z.object({
  zaman: zamanSemasi,
  ustParcalar: z.array(malzemeOzeti).nullable(),
  emirler: z.array(etkiEmri).nullable(),
  stok: z.array(z.object({ malzeme: malzemeOzeti, revizyon: z.string().nullable(), miktar: ondalikMetinSemasi, yer: z.string().nullable(), lotNo: z.string().nullable().optional() })).nullable(),
  sahada: z.array(z.object({ malzeme: malzemeOzeti, revizyon: z.string().nullable(), adet: z.number().int().nonnegative() })).nullable(),
  ncProgramlari: z.array(z.string()).nullable(),
  fai: z.enum(['tam_ve_kismi', 'kismi', 'gerekmez']),
  musteriOnayiGerekir: z.boolean().nullable(),
  // Bitmiş ve stokta duran seri sayısı.
  stoktakiSeri: z.number().int().nonnegative().nullable(),
  mrbAdayi: z.number().int().nonnegative().nullable(),
  // Aşağıdakiler 4952 öncesi analizde yoktur. Yoldaki malzeme: açık satın alma satırları.
  siparisler: z.array(z.object({
    siparisNo: z.string(), malzeme: malzemeOzeti, kalanMiktar: ondalikMetinSemasi, birim: z.string(), beklenenTeslim: tarihSemasi.nullable(),
  })).optional(),
  maliyetEtkisi: z.enum(ETKI_DEGERLERI).optional(),
  teslimatEtkisi: z.enum(ETKI_DEGERLERI).optional(),
  etkiNotu: z.string().nullable().optional(),
});
// Yeni talepte parça seçimi; kod ve ad malzemelerden (bağlı değilse null).
export const parcaAdaylariSorgusu = z.object({ ara: aramaMetni });
export const parcaAdaylariCevabi = z.object({ parcalar: z.array(malzemeOzeti) });
// Talepteki parça: yürürlükteki çizim revizyonu, tasarım otoritesi ve kullanım yeri sahibi modülden (bağlı değilse null).
export const talepMalzemesi = malzemeOzeti.extend({
  cizimRevizyonu: z.string().nullable(), tasarimOtoritesi: z.enum(TASARIM_OTORITELERI).nullable(),
  sozlesmeKonfigurasyonu: z.boolean().nullable(), kullanimYeri: z.array(malzemeOzeti).nullable(),
});
// Kurulun bir birimi. hakkim: okuyan kişinin bu satırda verebileceği imza; kendi biriminin (kendi) ya da yetkilisi olmayan birim adına (yerine).
export const kurulSatiri = z.object({
  birim: z.enum(KURUL_BIRIMLERI), hal: z.enum(KURUL_HALLERI),
  imza: kisiZamani.extend({ aciklama: z.string().nullable(), yerine: z.boolean() }).nullable(),
  hakkim: z.enum(KURUL_HAKLARI).nullable(),
});
export const talepCevabi = z.object({
  id: KIMLIK, no: z.string(), baslik: z.string(), aciklama: z.string().nullable(),
  onSinif: sinif.nullable(), sinif: sinif.nullable(), aciliyet,
  durum: talepDurumu,
  malzemeler: z.array(talepMalzemesi),
  cevaplar: siniflandirmaCevaplari.nullable(),
  etki: etkiAnalizi.nullable(),
  musteriReferansi: z.string().nullable(),
  acan: kisiZamani,
  emirId: KIMLIK.nullable(),
  // Kurul aşamasına gelmemiş ya da dört birim imzasından önce tek kararla kapanmış talepte null.
  kurul: z.array(kurulSatiri).nullable(),
  gecmis: z.array(gecmisSatiri),
  surum: surumSemasi,
});
// 4952: değişiklik emri olmadan yürürlüğe giren revizyonun kaydı. İçeriği değişmez, yalnız hâli ilerler.
const talepBagi = z.object({ id: KIMLIK, no: z.string() });
export const yururlukDegiseni = z.object({ yer: z.string().nullable(), alan: z.string(), eski: z.string().nullable(), yeni: z.string().nullable() });
export const yururlukKaydiSatiri = z.object({
  id: KIMLIK, tur: z.enum(YURURLUK_TURLERI), hal: z.enum(YURURLUK_KAYDI_HALLERI), kip: z.enum(YURURLUK_KIPLERI),
  eskiRevizyon: z.string().nullable(), revizyon: z.string(),
  // yururlukte: bu parçada yerine başka revizyon girmedi.
  malzemeler: z.array(malzemeOzeti.extend({ yururlukte: z.boolean() })),
  alan: kisiZamani,
  // Onaylayan birim sayısı; onay istenmediyse null.
  onaySayisi: z.number().int().min(0).max(4).nullable(),
  musteriOnayi: z.array(talepBagi),
});
// İş isteyenler (bekliyor, reddedildi) önce ve eskiden yeniye, sonra ötekiler yeniden eskiye.
export const yururlukKayitlariSorgusu = z.object({ ...sayfaSorguAlanlari });
export const yururlukKayitlariCevabi = listeCevapSemasi(yururlukKaydiSatiri).extend({ acikSayisi: z.number().int().min(0), enEskiAcik: zamanSemasi.nullable() });
export const yururlukKaydiCevabi = yururlukKaydiSatiri.extend({
  degisenler: z.object({ toplam: z.number().int().min(0), satirlar: z.array(yururlukDegiseni) }),
  kurul: z.array(kurulSatiri).nullable(),
  emir: talepBagi.nullable(),
  kabul: kisiZamani.extend({ gerekce: z.string() }).nullable(),
  // Okuyan kişi reddedilmiş revizyonu gerekçeyle kabul edebilir mi.
  kabulEdebilir: z.boolean(),
  // Yetkisi olan kişi görevler ayrılığı yüzünden kabul edemiyorsa nedeni ve çıkış yolu.
  kabulEngeli: z.string().nullable(),
});
export const yururlukKabulGovdesi = z.object({ gerekce: metin(1000, 'Kabul gerekçesini yazın.') });
// Yürürlüğe girmeyen revizyonun 409 ayrıntısı. uyar: kişi görüp sürdürmeden girmez (ONAY_GEREKLI). durdur: önce değişiklik emri gerekir (CAKISMA).
export const yururlukUyarisi = z.object({
  neden: z.literal(YURURLUK_UYARI_NEDENI), kip: z.enum(['durdur', 'uyar']), tur: z.enum(YURURLUK_TURLERI), malzemeler: z.array(malzemeOzeti), musteriOnayi: z.array(talepBagi),
});
export const taleplerSorgusu = z.object({
  ...sayfaSorguAlanlari, kapsam: listeKapsami, durum: talepDurumu.optional(), sinif: sinif.optional(), ara: aramaMetni,
});
export const talepListeSatiri = z.object({
  id: KIMLIK, no: z.string(), baslik: z.string(), sinif: sinif.nullable(), aciliyet, durum: talepDurumu,
  malzemeler: z.array(malzemeOzeti),
  acilis: zamanSemasi, acanAdi: z.string().nullable(), emirNo: z.string().nullable(),
});
export const talepListeCevabi = listeCevapSemasi(talepListeSatiri);

const revizyonBagi = z.object({ id: KIMLIK, etiket: z.string().nullable() }).nullable();
export const emirKalemi = z.object({
  id: KIMLIK, malzeme: malzemeOzeti,
  eskiCizimRevizyonu: revizyonBagi, yeniCizimRevizyonu: revizyonBagi,
  eskiRotaRevizyonu: revizyonBagi, yeniRotaRevizyonu: revizyonBagi,
  eskiYeniyeUyar: cevap.nullable(), yeniEskiyeUyar: cevap.nullable(),
  // Kurallar.ts değiştirilebilirlikten hesaplar; yeni parça kartını malzemeler açar (Aşama 2).
  yeniParcaNoGerekir: z.boolean().nullable(),
  yeniParcaNo: z.string().nullable(), yeniParcaAdi: z.string().nullable(),
  yeniParcaRevizyonu: z.string().nullable(),
  // Bütün etkilenen öğeler (çizim ve rota yukarıda da gösterilir); etiket sahibi modülden (bağlı değilse null).
  // NC öğesinde sürümler (3998): eski konfigürasyondaki, yeni kaydedilen onaylı sürüm; öteki türlerde null.
  ogeler: z.array(z.object({ tur: ogeTuru, eski: revizyonBagi, yeni: revizyonBagi, eskiSurum: KIMLIK.nullable(), yeniSurum: KIMLIK.nullable() })),
  ozet: z.string(),
});
export const gecerlilikCevabi = z.discriminatedUnion('tur', [
  z.object({ tur: z.literal('seri'), sonUrun: malzemeOzeti, ilkSeri: z.number().int().positive() }),
  z.object({ tur: z.literal('tarih'), tarih: tarihSemasi }),
  z.object({ tur: z.literal('tum') }),
]);
// 5411: stok kararının bugünkü etkisi. Miktarlar malzemenin birimindedir.
export const stokEtkisi = z.object({
  birim: z.string().nullable(),
  // Lotta (lotsuz stokta malzemede) bugün duran, yoldaki dahil.
  toplam: ondalikMetinSemasi,
  // Lotta duran, kırmızı olmayan parça; parca: adımdan geçmiş parçanın adı, işlenmemişte null. Yoldaki teslime ayrılan ayrıca.
  ayrilmayan: z.array(z.object({ parca: z.string().nullable(), miktar: ondalikMetinSemasi })), yolda: ondalikMetinSemasi,
  // Kararı bekleyen müşteri iadesi zaten karantinadadır.
  iadeBekliyor: z.boolean(),
  silinen: z.boolean(),
  // Kararın açtıkları. sonuc: kapanıştaki kalite kararı; tutuyor: açık ya da parçayı bir daha bırakmayan kararla kapanmış; baskaLot: kayıtta artık başka lot (boşsa hiç lot) yazıyor.
  uygunsuzluklar: z.array(z.object({
    kimlik: z.string(), no: z.string(), acik: z.boolean(), sonuc: z.string().nullable(), tutuyor: z.boolean(),
    ayrilan: ondalikMetinSemasi, birakilan: ondalikMetinSemasi, baskaLot: z.string().nullable(),
  })),
  // Lottaki kırmızı parçayı tutan başka açık uygunsuzluklar.
  baskaKayitlar: z.array(z.object({ kimlik: z.string(), no: z.string(), miktar: ondalikMetinSemasi })),
});
export const kararSatiri = z.object({
  id: KIMLIK, hedef: z.enum(KARAR_HEDEFLERI),
  // Hedef emir ise üretim emri, stok ise stok kaydı kimliği; etiket sahibi modülden (bağlı değilse null).
  hedefId: KIMLIK, hedefEtiketi: z.string().nullable(),
  // Hedef üretim emriyse emrin bugünkü durumu; öteki hedeflerde null.
  hedefDurumu: z.enum(HEDEF_DURUMLARI).nullable(),
  onerilenKod: kararKodu, mod: kararModu, gerekce: z.string(),
  // Uygulanabilir kodlar kurallar.ts'ten; verilen kod bu listede olmalı.
  izinliKodlar: z.array(kararKodu),
  verilenKod: kararKodu.nullable(), veren: kisiZamani.nullable(),
  sapmaReferansi: z.string().nullable(), not: z.string().nullable(),
  // Yalnız stok hedefinde dolu.
  stokEtkisi: stokEtkisi.nullable().optional(),
});
export const faiSarti = z.object({
  id: KIMLIK, kalemId: KIMLIK, tur: z.enum(FAI_TURLERI), durum: z.enum(FAI_DURUMLARI),
  // Yeni rotayla en az bir adım bitti mi; rota ve üretim emirleri bağlı değilse null.
  kanitVar: z.boolean().nullable(),
  onaylayan: kisiZamani.nullable(),
});
export const kapanisKosulu = z.object({ kosul: z.enum(KAPANIS_KOSULLARI), durum: z.enum(KOSUL_HALLERI), ayrinti: z.string().nullable() });
export const ecnTeyidi = z.object({
  bolum: z.enum(ECN_BOLUMLERI), hal: z.enum(ECN_TEYIT_HALLERI), okuyan: kisiZamani.nullable(), uygulayan: kisiZamani.nullable(),
  aciklama: z.string().nullable(),
});
// Yayından önce null. Numara ECO numarasından türer (ECN-0042 = ECO-0042).
export const ecnCevabi = z.object({ no: z.string(), teyitler: z.array(ecnTeyidi) });
export const emirCevabi = z.object({
  id: KIMLIK, no: z.string(), baslik: z.string(), sinif, durum: emirDurumu,
  talep: z.object({ id: KIMLIK, no: z.string() }).nullable(),
  musteriReferansi: z.string().nullable(),
  kalemler: z.array(emirKalemi),
  gecerlilik: gecerlilikCevabi.nullable(),
  kararlar: z.array(kararSatiri),
  // Yayınlanmış emrin kendi sayfasında henüz yayınlanmamış yeni çizim, model ve rota revizyonları: atölye o güne kadar eskisini görür.
  yayinBekleyen: z.array(z.object({
    kalemId: KIMLIK, malzeme: malzemeOzeti, tur: z.enum(YAYINI_IZLENEN_OGELER), etiket: z.string().nullable(), belgeId: KIMLIK.nullable(),
  })),
  fai: z.array(faiSarti),
  kapanisKosullari: z.array(kapanisKosulu),
  ecn: ecnCevabi.nullable(),
  // Yayında ECN'nin gideceği önerilen bölümler (öğelerden); yayında stok ve sipariş kararı çıkarsa depo ve satın alma eklenir.
  ecnOnerisi: z.array(z.enum(ECN_BOLUMLERI)),
  // Okuyan kişi kalan engelleri gerekçeyle aşıp kapatabilir mi (yalnız yönetici, doğrulamada; DY-29).
  gerekceyleKapanir: z.boolean(),
  // Maliyet sahibi modülden (stok, finans); bağlı değilse null.
  hurdaMaliyeti: ondalikMetinSemasi.nullable(),
  reworkMaliyeti: ondalikMetinSemasi.nullable(),
  koordinator: kisiZamani,
  kapanis: tarihSemasi.nullable(),
  gecmis: z.array(gecmisSatiri),
  surum: surumSemasi,
});
export const emirlerSorgusu = z.object({
  ...sayfaSorguAlanlari, kapsam: listeKapsami, durum: emirDurumu.optional(), sinif: sinif.optional(), ara: aramaMetni,
});
export const emirListeSatiri = z.object({
  id: KIMLIK, no: z.string(), baslik: z.string(), sinif, durum: emirDurumu, acilis: tarihSemasi, kapanis: tarihSemasi.nullable(),
  // Yayından önce null.
  gecerlilik: gecerlilikCevabi.nullable(),
  bekleyenKarar: z.number().int().nonnegative(), bekleyenFai: z.number().int().nonnegative(),
});
export const emirListeCevabi = listeCevapSemasi(emirListeSatiri);

// 3908: talep, emir ve ECN tek listede. Talepten açılmış emirde talep satırı ayrıca görünmez (emir onu taşır). Sıra son hareket, yenisi önce.
export const degisikliklerSorgusu = z.object({
  ...sayfaSorguAlanlari, kapsam: listeKapsami, suzgec: z.enum(DEGISIKLIK_SUZGECLERI).prefault('hepsi'), ara: aramaMetni,
});
const ogeEtiketi = z.object({ tur: ogeTuru, eski: z.string().nullable(), yeni: z.string().nullable() });
export const degisiklikSatiri = z.object({
  tur: z.enum(['talep', 'emir']), id: KIMLIK, no: z.string(),
  // Yayınlanan emirde ECN numarası; yayından önce ve talepte null.
  ecnNo: z.string().nullable(),
  baslik: z.string(), sinif: sinif.nullable(), aciliyet, durum: z.string(), durumAdi: z.string(),
  // Yedi aşamalı şeritteki yeri (0 Talep - 6 Kapanış, 7 kapandı); reddedilen ve geri çekilen talepte durdu doğrudur.
  asama: z.number().int().min(0).max(7), durdu: z.boolean(),
  malzemeler: z.array(malzemeOzeti),
  // Emirde değişen öğeler; etiket sahibi modülden (rota harfi, çizim revizyon kodu), bilinmiyorsa null. Talepte boş.
  ogeler: z.array(ogeEtiketi),
  // Sıradaki ilk adım; kapanmış kayıtta null. benim: oturumdaki kişi bu adımı yapabilir.
  siradaki: z.object({ adim: z.string(), islem: z.enum(GOREV_ISLEMLERI), benim: z.boolean() }).nullable(),
  yasIsGunu: z.number().int().nonnegative(), hedefIsGunu: z.number().int().positive(), gecikti: z.boolean(),
  gecerlilik: gecerlilikCevabi.nullable(),
  bekleyenKarar: z.number().int().nonnegative(),
  acilis: tarihSemasi,
  iz: kayitIziSemasi.optional(),
});
export const degisiklikListeCevabi = listeCevapSemasi(degisiklikSatiri).extend({
  // Süzgeç çiplerinin sayısı; kapsam ve aramayla, süzgeçten bağımsız.
  sayilar: z.object({ hepsi: z.number().int().nonnegative(), benim: z.number().int().nonnegative(), geciken: z.number().int().nonnegative() }),
});

// 3908: talep aşamasında etki önizlemesi (salt okunur; yayında kararlar yine yeniden hesaplanır). Kaynak bağlı değilse null.
export const etkiOnizlemeSorgusu = z.object({
  malzeme: z.preprocess((d) => (typeof d === 'string' ? d.split(',').filter((x) => x !== '') : d), z.array(z.coerce.number<number>().pipe(KIMLIK)).min(1).max(50)),
});
export const etkiOnizlemeCevabi = z.object({
  uretimEmri: z.number().int().nonnegative().nullable(), stokPartisi: z.number().int().nonnegative().nullable(),
  siparisSatiri: z.number().int().nonnegative().nullable(),
});

// 3908: ECO "Ne değişiyor" tablosu için parçanın öğe adayları: revizyonu sahibi modülde ayrı kayıt olan türler (teknik resim, rota).
// yururlukte: parçanın konfigürasyonundaki (yoksa sahibi modülde yürürlükteki) revizyon; yoksa null.
export const ogeAdayi = z.object({ id: KIMLIK, etiket: z.string(), durum: z.string().nullable() });
// nc (3998): parçanın NC programları; kilitli konfigürasyondaki sürüm (kilitteMi, sürümü bilinmiyorsa null) ve onaylı sürüm (onaylı değilse null).
// dogrulanan: doğrulanmış programın onayda alacağı sürüm (ECO onaydan önce taşır; Proses kapısı, 3998-3); doğrulanmış değilse null.
export const ncAdayi = z.object({
  programId: KIMLIK, ad: z.string(), kilitteMi: z.boolean(), kilitli: KIMLIK.nullable(), onayli: KIMLIK.nullable(), dogrulanan: KIMLIK.nullable(),
});
// modeller (3998-5): parçanın 3B model belgeleri; kilitli: konfigürasyondaki (yoksa yayındaki) revizyon.
export const modelAdayi = z.object({ belgeId: KIMLIK, ad: z.string(), kilitli: ogeAdayi.nullable(), adaylar: z.array(ogeAdayi) });
// markalama (3998-6-2): parçanın markalama tanımları; kilitteki sürüm (kilitte değilse ya da bilinmiyorsa null), bugünkü sürüm ve tanım
// kaydedilince alacağı sürüm (Markalama kaydı ECO kapısına sorar).
export const markalamaAdayi = z.object({
  tanimId: KIMLIK, ad: z.string(), kilitteMi: z.boolean(), kilitli: KIMLIK.nullable(), guncel: KIMLIK, sonraki: KIMLIK,
});
export const ogeAdaylariCevabi = z.object({
  turler: z.array(z.object({ tur: ogeTuru, yururlukte: ogeAdayi.nullable(), adaylar: z.array(ogeAdayi) })),
  nc: z.array(ncAdayi),
  modeller: z.array(modelAdayi),
  markalama: z.array(markalamaAdayi).prefault([]),
});

// Görevlerim: oturumdaki kişinin işlemlerine göre bekleyen işler, en çok geciken önce.
export const gorevSatiri = z.object({
  tur: z.enum(['talep', 'emir', 'yururluk']), id: KIMLIK, no: z.string(), baslik: z.string(), sinif: sinif.nullable(), aciliyet,
  adim: z.string(), islem: z.enum(GOREV_ISLEMLERI),
  yasIsGunu: z.number().int().nonnegative(), hedefIsGunu: z.number().int().positive(), gecikti: z.boolean(),
});
export const gorevlerimSorgusu = z.object({ kapsam: z.enum(GOREV_KAPSAMLARI).prefault('benim') });
export const gorevlerimCevabi = z.object({
  gorevler: z.array(gorevSatiri),
  // Düğme etiketleri için iki kapsamın sayısı; seçili kapsamdan bağımsız.
  benimSayisi: z.number().int().nonnegative(),
  ekipSayisi: z.number().int().nonnegative(),
  hat: z.array(z.object({ asama: z.enum(HAT_ASAMALARI), adet: z.number().int().nonnegative() })),
  // Son 90 tesis gününde kapanan değişiklik emri sayısı (1149 b).
  kapanan90Gun: z.number().int().nonnegative(),
  // Karar beklediği için atölyede başlatılamayan üretim emri ve onay bekleyen ilk parça kontrolü sayısı.
  bekletilenEmir: z.number().int().nonnegative(),
  bekleyenIlkParca: z.number().int().nonnegative(),
  sonKayitlar: z.array(gecmisSatiri.extend({ tur: z.enum(['talep', 'emir']), id: KIMLIK, kayitNo: z.string() })),
});

// Konfigürasyon: son ürünün serileri hangi revizyonla yapıldı. Seri markalama modülünden, durum stok ve sevkiyattan (Aşama 2).
export const konfigurasyonSerisi = z.object({
  seriNo: z.string(), revizyon: z.string().nullable(),
  // Ürünün mod seviyesi (parça revizyonunun modu); bağlı değilse null (1143 a).
  mod: z.number().int().positive().nullable(),
  durum: z.enum(SERI_DURUMLARI).nullable(), uyum: z.enum(UYUM_HALLERI),
  emirNo: z.string().nullable(), sapmaReferansi: z.string().nullable(),
  // Emir karantinadaysa true; bağlı değilse null.
  karantinada: z.boolean().nullable(),
});
// Bütün ürünlerin serileri tek, aranabilir liste (1144 a); son üretilen üstte. Arama seri no ya da ürün kodunda.
export const serilerSorgusu = z.object({ ...sayfaSorguAlanlari, ara: aramaMetni, uyum: z.enum(UYUM_HALLERI).optional() });
export const seriListeSatiri = konfigurasyonSerisi.extend({ sonUrun: malzemeOzeti });
export const seriListeCevabi = listeCevapSemasi(seriListeSatiri);
// Son ürün seçicisi. Aşama 1'de kalem ve geçerliliklerde geçen malzemeler; seri izlenip izlenmediği malzemelerden (bağlı değilse null).
export const sonUrunlerCevabi = z.object({ sonUrunler: z.array(malzemeOzeti.extend({ seriIzlenir: z.boolean().nullable() })) });
// Yürürlükteki konfigürasyon: parça başına yayımlı çizim ve rota revizyonu, NC programları; sahibi modül bağlı değilse null.
// Konfigürasyon kaydı (1642) parça revizyonunu, proses sürümünü ve öğe kimliklerini verir; etiketler sahibi modül bağlanınca dolar.
export const baselineSatiri = z.object({
  malzeme: malzemeOzeti, cizimRevizyonu: z.string().nullable(), rotaRevizyonu: z.string().nullable(),
  ncProgramlari: z.array(z.string()).nullable(), tasarimOtoritesi: z.enum(TASARIM_OTORITELERI).nullable(), durum: z.enum(PARCA_HALLERI).nullable(),
  parcaRevizyonu: z.string().nullable(), prosesSurumu: z.number().int().positive().nullable(),
  ogeler: z.array(z.object({ tur: ogeTuru, revizyonId: KIMLIK, etiket: z.string().nullable() })),
  // Değişiklik kaydı olmayan parçada satır sahibi modüllerin yürürlükteki kayıtlarından kurulur (3827): numara, an ve proses sürümü null.
  degisiklikNo: z.string().nullable(), yururluk: zamanSemasi.nullable(),
});
// Parçanın bu modülde yazılmış bütün konfigürasyonları (3827), son yayın üstte.
// İlk kilidin (3998) emri ve numarası yoktur.
export const konfigurasyonGecmisSatiri = z.object({
  sira: z.number().int().positive(), parcaRevizyonu: z.string().nullable(), emirId: KIMLIK.nullable(), degisiklikNo: z.string().nullable(),
  kaynak: z.enum(KILIT_KAYNAKLARI), yururluk: zamanSemasi,
  // Bu yayının ECN teyitleri (3832): uygulandı diyen bölüm sayısı ve toplam; ECN kaydı olmayan eski yayında null.
  ecn: z.object({ uygulandi: z.number().int().nonnegative(), toplam: z.number().int().positive() }).nullable(),
});
// Parçanın son üretim emirleri ve emre sabitlenen revizyonlar (3827). Rota uyumu: emrin rotası yürürlükteki revizyon mu; rotasız emirde null.
export const konfigurasyonEmri = z.object({
  id: KIMLIK, emirNo: z.string(), durum: z.enum(['taslak', 'planli', 'basladi', 'bitti', 'iptal']), adet: z.number().int().nonnegative(),
  rotaRevizyonu: z.string().nullable(), rotaYururlukte: z.boolean().nullable(), cizimRevizyonu: z.string().nullable(),
});
export const acikDegisiklik = z.discriminatedUnion('tur', [
  z.object({ tur: z.literal('talep'), id: KIMLIK, no: z.string(), baslik: z.string(), sinif: sinif.nullable(), durum: talepDurumu }),
  z.object({ tur: z.literal('emir'), id: KIMLIK, no: z.string(), baslik: z.string(), sinif, durum: emirDurumu }),
]);
export const revizyonStokSatiri = z.object({
  malzeme: malzemeOzeti, revizyon: z.string().nullable(), miktar: ondalikMetinSemasi, yer: z.string().nullable(), durum: z.enum(STOK_HALLERI).nullable(),
});
// Aile ipliği grafiği (1142 a): parça, rota, emir ve seri düğümleri, aralarındaki bağlar. Anahtar cevap içinde tekildir (ör. 'rev:12').
export const aileDugumu = z.object({
  anahtar: z.string(), katman: z.enum(IPLIK_KATMANLARI),
  // Üst satır: parça, rota, emir ya da seri aralığı; alt satır: durum, mod, değişiklik no.
  etiket: z.string(), ayrinti: z.string(), hal: z.enum(IPLIK_HALLERI),
  hedef: z.discriminatedUnion('tur', [
    z.object({ tur: z.literal('malzeme'), id: KIMLIK }),
    z.object({ tur: z.literal('uretim-emri'), id: KIMLIK }),
    z.object({ tur: z.literal('seri'), seriNo: z.string() }),
  ]).nullable(),
});
// Kesikli: karma rota ya da sistem öncesi kayıt.
export const aileBagi = z.object({ kaynak: z.string(), hedef: z.string(), kesikli: z.boolean() });
export const aileIpligi = z.object({ dugumler: z.array(aileDugumu), baglar: z.array(aileBagi) });
// 3998: parçanın belge türü başına kilitli, yürürlükteki ve bekleyen revizyonu. Sahibi modül bağlı değilse bagli false ve değerler null.
// NC programı programa göre ayrı satırdır (anahtar nc-programi:<id>). Geçmiş, matris için her konfigürasyonun öğe etiketleridir.
export const belgeSatiri = z.object({
  anahtar: z.string(), tur: z.enum(BELGE_SATIR_TURLERI), ad: z.string(), kaynakModul: z.string(), bagli: z.boolean(),
  kilitli: z.string().nullable(), yururlukte: z.string().nullable(), bekleyenler: z.array(z.string()), durum: z.enum(BELGE_UYUM_HALLERI),
});
export const kilitOzeti = z.object({
  sira: z.number().int().positive(), kaynak: z.enum(KILIT_KAYNAKLARI), emirId: KIMLIK.nullable(), degisiklikNo: z.string().nullable(), zaman: zamanSemasi,
});
export const parcaRevizyonlariCevabi = z.object({
  malzeme: malzemeOzeti,
  kilit: kilitOzeti.nullable(),
  satirlar: z.array(belgeSatiri),
  gecmis: z.array(kilitOzeti.extend({ ogeler: z.array(z.object({ anahtar: z.string(), etiket: z.string() })) })),
  // Konfigürasyonu olmayan ve yürürlükte en az bir belgesi olan parça kilitlenebilir.
  ilkKilitYapilabilir: z.boolean(),
});
export const konfigurasyonCevabi = z.object({
  sonUrun: malzemeOzeti,
  baseline: z.array(baselineSatiri).nullable(),
  // Son ürünü ya da altındaki parçaları etkileyen, kapanmamış talep ve emirler (yalnız bu modülün verisi).
  acikDegisiklikler: z.array(acikDegisiklik),
  // Markalama bağlı değilse null.
  seriler: z.array(konfigurasyonSerisi).nullable(),
  // Stok bağlı değilse null.
  revizyonStogu: z.array(revizyonStokSatiri).nullable(),
  gecerlilikler: z.array(z.object({ emirId: KIMLIK, emirNo: z.string(), ilkSeri: z.number().int().positive(), durum: emirDurumu })),
  // Rota, üretim emirleri ya da markalama bağlı değilse null.
  aileIpligi: aileIpligi.nullable(),
  revizyonGecmisi: z.array(konfigurasyonGecmisSatiri),
  emirler: z.array(konfigurasyonEmri),
});
export const izlenebilirlikSorgusu = z.object({ sonUrunMalzemeId: z.coerce.number<number>().pipe(KIMLIK), seriNo: metin(60, 'Seri numarasını yazın.') });
export const iplikDugumu = z.object({
  katman: z.enum(IPLIK_KATMANLARI), etiket: z.string(), revizyon: z.string().nullable(), degisiklikNo: z.string().nullable(),
});
// Soy ağacı (1145 a): bileşenler ve operasyonlar; null bağlı değil, boş dizi kayıt yok (geçiş öncesi).
export const soyOperasyonu = z.object({
  adimKodu: z.string(), aciklama: z.string().nullable(), isMerkezi: z.string().nullable(), ncProgrami: z.string().nullable(),
  ncOzeti: z.string().nullable(), kisiAdi: z.string().nullable(), zaman: zamanSemasi.nullable(),
});
export const sapmaSatiri = z.object({
  referans: z.string(), degisiklikNo: z.string(), kapsam: z.string().nullable(), kalem: malzemeOzeti.nullable(),
  revizyon: z.string().nullable(), emirNo: z.string().nullable(), bitis: tarihSemasi.nullable(),
});
export const izlenebilirlikCevabi = z.object({
  sonUrun: malzemeOzeti, seriNo: z.string(), uyum: z.enum(UYUM_HALLERI),
  modSeviyesi: z.number().int().positive().nullable(),
  emirRevizyonu: z.number().int().positive().nullable(),
  not: z.string().nullable(),
  iplik: z.array(iplikDugumu).nullable(),
  soyAgaci: z.object({ bilesenler: z.array(z.string()).nullable(), operasyonlar: z.array(soyOperasyonu).nullable() }),
  sapmalar: z.array(sapmaSatiri),
});

// Raporlar: tarih aralığı verilmezse son 12 ay.
export const raporSorgusu = z.object({ baslangic: tarihSemasi.optional(), bitis: tarihSemasi.optional() });
export const raporCevabi = z.object({
  cevrim: z.array(z.object({ emirNo: z.string(), sinif, acilis: tarihSemasi, kapanis: tarihSemasi, isGunu: z.number().int().nonnegative() })),
  // ECO başına; ekran yığılmış çubuk çizer.
  kararDagilimi: z.array(z.object({
    emirNo: z.string(), otomatik: z.number().int().nonnegative(), onayli: z.number().int().nonnegative(), mrb: z.number().int().nonnegative(),
  })),
  // Malzeme başına son 180 günde yayımlanan rota revizyonu sayısı (1176 a); rota bağlı değilse null.
  rotaOlgunlugu: z.array(z.object({ malzeme: malzemeOzeti, rotaRevizyonu: z.number().int().nonnegative() })).nullable(),
  // ECO başına maliyet; aşağıdaki iki alan toplamdır. Stok ve finans bağlı değilse null.
  maliyetler: z.array(z.object({ emirNo: z.string(), hurda: ondalikMetinSemasi.nullable(), rework: ondalikMetinSemasi.nullable() })),
  hurdaMaliyeti: ondalikMetinSemasi.nullable(),
  reworkMaliyeti: ondalikMetinSemasi.nullable(),
  // Onaysız NC programıyla başlatılmak istenip engellenen iş; NC doğrulama Aşama 2'de bağlanır, o zamana kadar null.
  engellenenNcDenemesi: z.number().int().nonnegative().nullable(),
});

// Arama kayıt no ve olay alanlarında (1175 a).
export const olaylarSorgusu = z.object({
  ...listeSorguAlanlari(['zaman']), ilgili: z.enum(OLAY_ILGILILERI).optional(), tur: z.enum(OLAY_TURLERI).optional(), ara: aramaMetni,
});
export const olaySatiri = z.object({
  id: KIMLIK, zaman: zamanSemasi, tur: z.enum(OLAY_TURLERI), ilgili: z.enum(OLAY_ILGILILERI).nullable(),
  kayitNo: z.string(),
  // Olay alanları ad -> değer; yalnız metin.
  alanlar: z.record(z.string(), z.string()),
});
export const olayListeCevabi = listeCevapSemasi(olaySatiri);

export type TalepAcGovdesi = z.input<typeof talepAcGovdesi>;
export type SiniflandirGovdesi = z.input<typeof siniflandirGovdesi>;
export type EtkiAnaliziGovdesi = z.input<typeof etkiAnaliziGovdesi>;
export type CcbGovdesi = z.input<typeof ccbGovdesi>;
export type KurulSatiri = z.infer<typeof kurulSatiri>;
export type YururlukDegiseni = z.infer<typeof yururlukDegiseni>;
export type YururlukKaydiSatiri = z.infer<typeof yururlukKaydiSatiri>;
export type YururlukKayitlariSorgusu = z.output<typeof yururlukKayitlariSorgusu>;
export type YururlukKayitlariCevabi = z.infer<typeof yururlukKayitlariCevabi>;
export type YururlukKaydiCevabi = z.infer<typeof yururlukKaydiCevabi>;
export type YururlukKabulGovdesi = z.output<typeof yururlukKabulGovdesi>;
export type YururlukUyarisi = z.infer<typeof yururlukUyarisi>;
export type GeriCekGovdesi = z.input<typeof geriCekGovdesi>;
export type MusteriOnayiGovdesi = z.input<typeof musteriOnayiGovdesi>;
export type KalemKaydetGovdesi = z.input<typeof kalemKaydetGovdesi>;
export type GeriGonderGovdesi = z.input<typeof geriGonderGovdesi>;
export type Gecerlilik = z.output<typeof gecerlilikSemasi>;
export type YayinlaGovdesi = z.input<typeof yayinlaGovdesi>;
export type KararGovdesi = z.input<typeof kararGovdesi>;
export type FaiOnayGovdesi = z.input<typeof faiOnayGovdesi>;
export type KapatGovdesi = z.input<typeof kapatGovdesi>;
export type EcnTeyitGovdesi = z.input<typeof ecnTeyitGovdesi>;
export type EcnCevabi = z.output<typeof ecnCevabi>;
export type GecmisSatiri = z.output<typeof gecmisSatiri>;
export type EtkiAnalizi = z.output<typeof etkiAnalizi>;
export type ParcaAdaylariSorgusu = z.output<typeof parcaAdaylariSorgusu>;
export type ParcaAdaylariCevabi = z.output<typeof parcaAdaylariCevabi>;
export type TalepMalzemesi = z.output<typeof talepMalzemesi>;
export type TalepCevabi = z.output<typeof talepCevabi>;
export type TaleplerSorgusu = z.output<typeof taleplerSorgusu>;
export type TalepListeSatiri = z.output<typeof talepListeSatiri>;
export type TalepListeCevabi = z.output<typeof talepListeCevabi>;
export type EmirKalemi = z.output<typeof emirKalemi>;
export type KararSatiri = z.output<typeof kararSatiri>;
export type StokEtkisi = z.output<typeof stokEtkisi>;
export type FaiSarti = z.output<typeof faiSarti>;
export type EmirCevabi = z.output<typeof emirCevabi>;
export type EmirlerSorgusu = z.output<typeof emirlerSorgusu>;
export type EmirListeSatiri = z.output<typeof emirListeSatiri>;
export type EmirListeCevabi = z.output<typeof emirListeCevabi>;
export type DegisikliklerSorgusu = z.output<typeof degisikliklerSorgusu>;
export type DegisiklikSatiri = z.output<typeof degisiklikSatiri>;
export type DegisiklikListeCevabi = z.output<typeof degisiklikListeCevabi>;
export type EtkiOnizlemeSorgusu = z.output<typeof etkiOnizlemeSorgusu>;
export type EtkiOnizlemeCevabi = z.output<typeof etkiOnizlemeCevabi>;
export type OgeAdayi = z.output<typeof ogeAdayi>;
export type NcAdayi = z.output<typeof ncAdayi>;
export type MarkalamaAdayi = z.output<typeof markalamaAdayi>;
export type ModelAdayi = z.output<typeof modelAdayi>;
export type OgeAdaylariCevabi = z.output<typeof ogeAdaylariCevabi>;
export type GorevSatiri = z.output<typeof gorevSatiri>;
export type GorevlerimSorgusu = z.output<typeof gorevlerimSorgusu>;
export type GorevlerimCevabi = z.output<typeof gorevlerimCevabi>;
export type SonUrunlerCevabi = z.output<typeof sonUrunlerCevabi>;
export type BaselineSatiri = z.output<typeof baselineSatiri>;
export type AcikDegisiklik = z.output<typeof acikDegisiklik>;
export type RevizyonStokSatiri = z.output<typeof revizyonStokSatiri>;
export type AileDugumu = z.output<typeof aileDugumu>;
export type AileBagi = z.output<typeof aileBagi>;
export type AileIpligi = z.output<typeof aileIpligi>;
export type KonfigurasyonCevabi = z.output<typeof konfigurasyonCevabi>;
export type KonfigurasyonGecmisSatiri = z.output<typeof konfigurasyonGecmisSatiri>;
export type BelgeSatiri = z.output<typeof belgeSatiri>;
export type ParcaRevizyonlariCevabi = z.output<typeof parcaRevizyonlariCevabi>;
export type KonfigurasyonEmri = z.output<typeof konfigurasyonEmri>;
export type SerilerSorgusu = z.output<typeof serilerSorgusu>;
export type SeriListeSatiri = z.output<typeof seriListeSatiri>;
export type SeriListeCevabi = z.output<typeof seriListeCevabi>;
export type SoyOperasyonu = z.output<typeof soyOperasyonu>;
export type SapmaSatiri = z.output<typeof sapmaSatiri>;
export type IzlenebilirlikSorgusu = z.output<typeof izlenebilirlikSorgusu>;
export type IzlenebilirlikCevabi = z.output<typeof izlenebilirlikCevabi>;
export type RaporSorgusu = z.output<typeof raporSorgusu>;
export type RaporCevabi = z.output<typeof raporCevabi>;
export type OlaylarSorgusu = z.output<typeof olaylarSorgusu>;
export type OlaySatiri = z.output<typeof olaySatiri>;
export type OlayListeCevabi = z.output<typeof olayListeCevabi>;
