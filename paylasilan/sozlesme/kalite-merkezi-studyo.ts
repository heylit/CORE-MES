import { z } from 'zod';
import { zamanSemasi } from '../zaman.ts';

// Teknik resim, model, balon, numune planı, numune ve ölçüm (595 1 b, 597 a, 600 a): sahibi Kalite Merkezi'dir. Arkon kalite istasyonu
// ve Hazırlık bunları okur; ölçümü ve numune kararını Kalite Merkezi'nin disari.ts komutuyla yazar.

const kimlik = z.coerce.number<number>().int().positive().max(2147483647);
export const kmStudyoParcaParametresi = z.object({ malzemeNo: kimlik });
export const kmStudyoResimParametresi = z.object({ resimId: kimlik });
export const kmStudyoEmirParametresi = z.object({ uretimEmriId: kimlik });
export const kmStudyoNumuneParametresi = z.object({ numuneId: kimlik });
export const kmStudyoBalonParametresi = z.object({ balonId: kimlik });

export const KM_RESIM_TURLERI = ['resim', 'model'] as const;
// Özel karakteristik sınıfı: CC emniyet/mevzuat, KK müşterinin kritik karakteristiği, SC önemli (uyum, işlev), IC iç önemli;
// boş = standart (4207 madde 2).
export const KM_KARAKTERISTIK_SINIFLARI = ['CC', 'KK', 'SC', 'IC'] as const;
export const KM_OLCU_BIRIMLERI = ['mm', 'inc', 'derece', 'ra_um', 'nm'] as const;
export const KM_BALON_YONTEMLERI = ['cmm', 'elle'] as const;
// 3848-3: kontrol planı aşaması; ön seri güvenli devreye almadır (artırılmış sıklık).
export const KM_KONTROL_ASAMALARI = ['prototip', 'on_seri', 'seri'] as const;
// Tek balon için istenen yerleşim (894 a): yazının yanı ya da kenar şeridi; yoksa ekran seçer.
export const KM_BALON_YER_KIPLERI = ['yakin', 'serit'] as const;
export const KM_OLCUM_KAYNAKLARI = ['operator', 'kalite', 'cmm'] as const;
export const KM_NITEL_SONUCLAR = ['gecer', 'gecmez'] as const;
export const KM_NUMUNE_KARARLARI = ['onay', 'ret', 'sapma'] as const;
export const KM_NUMUNE_DURUMLARI = ['bekliyor', 'olculuyor', 'onay', 'ret', 'sapma'] as const;

// Sayısal alanlar metin döner (numeric): yuvarlama ekranda olmaz, değer olduğu gibi gelir.
const sayiMetni = z.string().regex(/^-?\d+(\.\d+)?$/);

// Balonlama listesinin bilgi alanları (4207): ölçüm ve uygunluk hesabını değiştirmez; adet yalnız bilgidir.
export const kmBalonAyrintisi = z.object({
  detay: z.string().nullable(),
  musteriKodu: z.string().nullable(),
  tanim: z.string().nullable(),
  birim: z.enum(KM_OLCU_BIRIMLERI).nullable(),
  datum: z.string().nullable(),
  adet: z.number().int().nullable(),
  olcumNotu: z.string().nullable(),
});

export const kmBalon = z.object({
  id: z.number().int(),
  no: z.number().int().positive(),
  nominal: z.string(),
  tolerans: z.string().nullable(),
  alt: sayiMetni.nullable(),
  ust: sayiMetni.nullable(),
  alet: z.string().nullable(),
  siklik: z.string().nullable(),
  kritik: z.boolean(),
  yontem: z.enum(KM_BALON_YONTEMLERI).nullable(),
  olcuAletiGerekir: z.boolean(),
  tur: z.string().nullable(),
  sayfa: z.number().int().positive().nullable(),
  x: z.number().nullable(),
  y: z.number().nullable(),
  yaziKutusu: z.array(z.number()).length(5).nullable(),
  // Elle konan balon yeri (resim birimi) ve istenen yerleşim (894 a, 913 a). Sunucu hep gönderir; isteğe bağlılık bu alanları
  // bilmeyen okuyucular içindir.
  yer: z.tuple([z.number(), z.number()]).nullable().optional(),
  yerKipi: z.enum(KM_BALON_YER_KIPLERI).nullable().optional(),
  // 1995 a: eski revizyondan kopyalanan balonun yeri yeni resimde kontrol bekler. Sunucu hep gönderir (isteğe bağlılık yukarıdaki gibi).
  yerKontrol: z.boolean().optional(),
  // 3848-1: özel karakteristik sınıfı ve ölçüyü oluşturan operasyon (gizli kimliği). Sunucu hep gönderir (isteğe bağlılık yukarıdaki gibi).
  sinif: z.enum(KM_KARAKTERISTIK_SINIFLARI).nullable().optional(),
  olusturanOperasyonId: z.number().int().nullable().optional(),
  // 3848-3: kontrol planının tepki planı (uygunsuzlukta ne yapılır). Sunucu hep gönderir (isteğe bağlılık yukarıdaki gibi).
  tepkiPlani: z.string().nullable().optional(),
  // 4207: sunucu hep gönderir (isteğe bağlılık yukarıdaki gibi).
  ayrinti: kmBalonAyrintisi.optional(),
  surum: z.number().int().positive(),
});

// 3693: bir resmin (revizyonun) balonları adlı gruplara ayrılır; operasyon en çok bir gruba bağlanır, grup birden çok operasyonda kullanılabilir.
// Üyelik balon numarasıyladır; operasyon gizli kimliğiyle bağlıdır, opNo rotanın güncel numarasıdır (rotada yoksa null).
export const kmBalonGrubu = z.object({
  id: z.number().int(),
  ad: z.string(),
  balonlar: z.array(z.number().int().positive()),
  operasyonlar: z.array(z.object({ operasyonId: z.number().int(), opNo: z.number().int().nullable() })),
});

// 3970 a: kontrol planının proses karakteristiği satırı (balonsuz proses parametresi). Bağ PFMEA zincirinin parça içindeki kararlı
// numarasıyladır (zincirNo); zincir PFMEA'dan silinmişse satır kalır.
// 4999: satır operasyona kimliğiyle bağlıdır; rota yeniden dizilince operasyonunda kalır. Kimliği boş satır (hangi operasyona yazıldığı kesin
// bilinmeyen eski satır) hiçbir operasyonun sayılmaz; kayitliOpNo yazıldığı numaradır.
export const kmProsesSatiri = z.object({
  operasyonId: z.number().int().positive().max(2147483647).nullable(),
  kayitliOpNo: z.number().int().positive().max(9999),
  karakteristik: z.string().trim().min(1).max(120),
  spesifikasyon: z.string().trim().min(1).max(120).nullable(),
  olcum: z.string().trim().min(1).max(120).nullable(),
  numune: z.string().trim().min(1).max(60).nullable(),
  siklik: z.string().trim().min(1).max(60).nullable(),
  tepki: z.string().trim().min(1).max(300).nullable(),
  zincirNo: z.number().int().positive().max(2147483647).nullable(),
});
// opNo: operasyonun yürürlükteki rotadaki bugünkü numarası; operasyon rotada değilse ya da bilinmiyorsa boş.
export const kmProsesKarakteristigi = kmProsesSatiri.extend({ opNo: z.number().int().positive().nullable() });

export const kmResim = z.object({
  id: z.number().int(),
  malzemeNo: z.number().int(),
  tur: z.enum(KM_RESIM_TURLERI),
  merkezBelgeId: z.number().int(),
  ozet: z.string(),
  ad: z.string(),
  revizyon: z.string().nullable(),
  aktif: z.boolean(),
  surum: z.number().int().positive(),
  eklendi: zamanSemasi,
  // 1995 a: aynı belgenin daha yeni revizyonu parçaya alındıysa bu resim eski revizyondur: görünür, planı değiştirilmez, yeniye kopyalanır.
  // Sunucu hep gönderir; isteğe bağlılık bu alanı bilmeyen okuyucular içindir.
  eski: z.boolean().optional(),
  balonlar: z.array(kmBalon),
  // 3693: sunucu hep gönderir; isteğe bağlılık bu alanları bilmeyen okuyucular içindir. Operasyona hiç grup bağlı değilse bütün balonlar geçerlidir.
  gruplar: z.array(kmBalonGrubu).optional(),
  gruplarSurum: z.number().int().positive().optional(),
  // 3848-1: karakteristik sınıfı ve oluşturan operasyon resim başına bütün yazılır; sürümü kontrol planı ve gruplardan ayrıdır.
  karakteristikSurum: z.number().int().positive().optional(),
  // 3848-3: kontrol planı aşaması ve tepki planı resim başına bütün yazılır; sürümü kontrol planı (balonlar) sürümünden ayrıdır.
  kontrolAsamasi: z.enum(KM_KONTROL_ASAMALARI).nullable().optional(),
  kontrolTablosuSurum: z.number().int().positive().optional(),
  // 3970 a: sunucu hep gönderir (sıra listedeki sıradır).
  prosesKarakteristikleri: z.array(kmProsesKarakteristigi).optional(),
  // 3998-4: resmin son kontrol planı yayını (yoksa null); `guncel` bugünkü plan yayındakiyle aynıysa true. Sunucu hep gönderir.
  kontrolPlaniYayini: z.object({ revizyon: z.number().int().positive(), yayin: zamanSemasi, guncel: z.boolean() }).nullable().optional(),
});

// Numune kuralı: ne zaman (ilk parça, her n parça, n dakikada bir, vardiya başı, son parça, AQL lot kabulü), kim ölçer (kalite, operatör), hangi
// balonlar (hepsi, kritikler ya da balon numaraları) ve parçanın kalite kararı beklemesi (kapı).
export const KM_NUMUNE_ZAMANLARI = ['ilk', 'her', 'sure', 'vardiya', 'son', 'aql'] as const;
// Kalite Merkezi'nin ISO 2859-1 tablosundaki seçenekler (sunucu kalite-merkezi/kurallar.ts AQL_SEVIYELERI, AQL_DEGERLERI; eşitliği test tutar).
export const KM_AQL_SEVIYELERI = ['S-1', 'S-2', 'S-3', 'S-4', 'I', 'II', 'III'] as const;
export const KM_AQL_DEGERLERI = ['%100', '0.010', '0.015', '0.025', '0.040', '0.065', '0.10', '0.15', '0.25', '0.40', '0.65', '1.0', '1.5', '2.5', '4.0', '6.5', '10'] as const;
const kmAqlDegeri = z.enum(KM_AQL_DEGERLERI);
export const kmAqlAyari = z.object({ seviye: z.enum(KM_AQL_SEVIYELERI), kr: kmAqlDegeri, mj: kmAqlDegeri, mn: kmAqlDegeri });
export type KmAqlAyari = z.infer<typeof kmAqlAyari>;
export const kmNumuneKurali = z.object({
  kimlik: z.string().min(1).max(40),
  ne: z.enum(KM_NUMUNE_ZAMANLARI),
  n: z.number().int().positive().max(100000).optional(),
  kim: z.array(z.enum(['kalite', 'operator'])).min(1).max(2),
  balonlar: z.union([z.literal('hepsi'), z.literal('kritik'), z.array(z.number().int().positive()).min(1).max(500)]),
  kapi: z.boolean().optional(),
  // 4367: AQL lot kuralı (ISO 2859-1): muayene seviyesi ve sınıf AQL'leri; yalnız ne = 'aql'.
  aql: kmAqlAyari.optional(),
}).refine((k) => (k.ne === 'her' || k.ne === 'sure') === (k.n !== undefined), 'Her n parça ve süre kuralında n verilir, ötekilerde verilmez.')
  .refine((k) => (k.ne === 'aql') === (k.aql !== undefined), 'AQL ayarı yalnız AQL lot kuralında verilir.');
// operasyonId: sunucu hep gönderir; planın bağlı olduğu operasyon (numarası rotada hiç verilmemiş eski planda boş).
export const kmNumunePlani = z.object({
  opNo: z.number().int().positive(), operasyonId: z.number().int().nullable().optional(), kurallar: z.array(kmNumuneKurali).max(50), surum: z.number().int().positive(),
});

// `alinmamis`: malzeme kartına Çizim Merkezi'nde bağlı, yayındaki PDF ve 3B modelden parçaya hiç alınmamışların sayısı (1993 a); kaldırılan sayılmaz.
// 3693: `operasyonlar` yürürlükteki rotanın operasyonlarıdır (grup atama listesi); kimlik gizli operasyon kimliği, opNo rotanın bugünkü numarasıdır.
export const kmStudyoParcaCevabi = z.object({
  // bagsizNumunePlanlari (4999): operasyonu rotada olmayan ve yazıldığı OP numarasını bugün başka operasyon taşıyan planlar; opNo o eski numaradır.
  resimler: z.array(kmResim), numunePlanlari: z.array(kmNumunePlani), bagsizNumunePlanlari: z.array(kmNumunePlani).optional(), alinmamis: z.number().int().nonnegative(),
  operasyonlar: z.array(z.object({ operasyonId: z.number().int(), opNo: z.number().int(), ad: z.string().optional() })).optional(),
});
// Kartına bağlı yayındaki belgeler parçaya alınır; parçadan elle kaldırılmış revizyon geri getirilmez (1993 a).
export const kmStudyoEsitlemeCevabi = z.object({ eklenen: z.number().int().nonnegative() });
// Resim ve modeller listesi (799): parça başına etkin resim, 3B model ve balon sayısı, kuralı olan numune planı sayısı. `merkezde`:
// Çizim Merkezi'nde malzeme kartına bağlı, yayındaki PDF ve 3B model sayısı (1306); alınmış olanlar da sayılır.
export const kmStudyoOzeti = z.object({
  malzemeNo: z.number().int(),
  resim: z.number().int().nonnegative(),
  model: z.number().int().nonnegative(),
  balon: z.number().int().nonnegative(),
  numunePlani: z.number().int().nonnegative(),
  merkezde: z.number().int().nonnegative(),
});
export const kmStudyoOzetleriCevabi = z.object({ parcalar: z.array(kmStudyoOzeti) });
export const kmNumunePlaniCevabi = z.object({ plan: kmNumunePlani });
// 3689-2: ilk parça onayının tek kaynağı numune planıdır. Rota ekranı parçanın yürürlükteki rotasındaki her op için planın ilk parça
// durumunu okur; plan yoksa null; `ilkParca` null ise plan ilk parçayı belirlemez (kapılı ilk parça yok): ikisinde de rotadaki eski seçim geçerli.
export const kmIlkParcaKaynagiCevabi = z.object({
  operasyonlar: z.array(z.object({
    opNo: z.number().int().positive(), ad: z.string(),
    // 4367 D4: opun numune planında AQL lot kuralı var mı (rota adımında bilgi satırı). Eski sunucu alanı göndermez.
    plan: z.object({ ilkParca: z.boolean().nullable(), surum: z.number().int().positive(), aql: z.boolean().optional() }).nullable(),
  })),
});
// 3689-2: plan geçmişi denetim kaydındaki yazımlardan, yeniden eskiye; kurallar okunamayan eski gövdede null.
export const kmNumunePlaniGecmisiCevabi = z.object({
  kayitlar: z.array(z.object({ zaman: z.string(), kisiAd: z.string().nullable(), kurallar: z.array(kmNumuneKurali).nullable() })),
});

// Belge merkezindeki yayındaki resim ya da model parçaya alınır; aynı belgenin aynı dosyası ikinci kez alınmaz (var olan döner).
export const kmResimEkleGovdesi = z.object({
  malzemeNo: kimlik,
  merkezBelgeId: kimlik,
  revizyon: z.string().trim().min(1).max(20).nullish(),
});
export const kmResimCevabi = z.object({ resim: kmResim });
// 1995 a: eski revizyonun planı balonu olmayan yeni revizyona kopyalanır; hedefin sürümüyle.
export const kmPlanKopyalaGovdesi = z.object({ kaynakResimId: kimlik, surum: z.number().int().positive() });
// Resim alma seçicisi: belge merkezinde yayında olan PDF ve 3B modeller (belge-merkezi/disari.ts yayindakiBelgeler); arama belge adında.
export const KM_MERKEZ_BICIMLERI = ['pdf', 'step', 'stl', 'iges'] as const;
// Parça verilirse o malzeme kartına Çizim Merkezi'nde bağlı belgeler önce ve `bagli` işaretiyle gelir (1306).
export const kmMerkezBelgeSorgusu = z.object({ ara: z.string().trim().max(80).optional(), malzemeNo: z.coerce.number<number>().int().positive().max(2147483647).optional() });
export const kmMerkezBelgesi = z.object({
  // 2138-2: revKodu gösterilen revizyon kodu (resmin kodu, yoksa bağlı malzeme kartının revizyonu); harf merkezin iç sırasıdır, gösterilmez.
  id: z.number().int().positive(), ad: z.string(), harf: z.string(), revKodu: z.string().nullable().optional(), tur: z.enum(KM_RESIM_TURLERI), bicim: z.enum(KM_MERKEZ_BICIMLERI), ozet: z.string(),
  bagli: z.boolean(),
});
export const kmMerkezBelgeleriCevabi = z.object({ belgeler: z.array(kmMerkezBelgesi) });
// Resim parçadan kaldırılır (pasif); balonları ve ölçümleri silinmez. Sürüm, başkasının aynı anda yaptığı değişikliği ezmemek içindir.
export const kmSurumGovdesi = z.object({ surum: z.number().int().positive().max(2147483647) });

// Kontrol planı (balonlar) resim başına bütün olarak yazılır: listede olmayan etkin balon kaldırılır (pasif), kimliği olan güncellenir,
// kimliksiz eklenir. Resmin sürümü planın sürümüdür.
const sinirGirdisi = z.string().trim().regex(/^-?\d{1,9}([.,]\d{1,6})?$/, 'Sınır en çok altı ondalıklı bir sayı olmalı.').transform((d) => d.replace(',', '.'));
const kisaMetin = (n: number) => z.string().trim().max(n).transform((m) => (m === '' ? null : m)).nullish();
const sonlu = z.number().finite();
// Balon yeri resmin içindedir: eksi ve aşırı büyük değer yoktur (veritabanı kısıtıyla aynı).
const sayfaKonumu = z.number().finite().min(0).max(1000000);
export const kmBalonYeri = z.tuple([sayfaKonumu, sayfaKonumu]);
// Sınırlar veritabanı kısıtıyla aynı.
export const kmBalonAyrintisiGirdisi = z.object({
  detay: kisaMetin(40),
  musteriKodu: kisaMetin(20),
  tanim: kisaMetin(120),
  birim: z.enum(KM_OLCU_BIRIMLERI).nullish(),
  datum: kisaMetin(40),
  adet: z.number().int().min(1).max(999).nullish(),
  olcumNotu: kisaMetin(300),
});
export const kmBalonGirdisi = z.object({
  id: kimlik.optional(),
  no: z.number().int().positive().max(9999),
  nominal: z.string().trim().min(1).max(80),
  tolerans: kisaMetin(80),
  alt: sinirGirdisi.nullish(),
  ust: sinirGirdisi.nullish(),
  alet: kisaMetin(80),
  siklik: kisaMetin(80),
  kritik: z.boolean(),
  yontem: z.enum(KM_BALON_YONTEMLERI).nullish(),
  olcuAletiGerekir: z.boolean(),
  tur: kisaMetin(40),
  sayfa: z.number().int().positive().max(9999).nullish(),
  x: sonlu.nullish(),
  y: sonlu.nullish(),
  yaziKutusu: z.array(sonlu).length(5).nullish(),
  yer: kmBalonYeri.nullish(),
  yerKipi: z.enum(KM_BALON_YER_KIPLERI).nullish(),
  // Verilmezse balonun var olan ayrıntısı korunur (ayrıntıyı bilmeyen yazıcılar silmesin); verilirse bütün olarak yazılır.
  ayrinti: kmBalonAyrintisiGirdisi.optional(),
});
// Grup planı resim başına bütün yazılır (balon planı gibi); sürüm gruplarSurum'dur, kontrol planının sürümünü artırmaz. Grup kimliği verilirse
// güncellenir, verilmezse eklenir; listede olmayan grup silinir ve atamaları kalkar. Atama gruba adıyla bağlanır (yeni grubun kimliği yoktur).
export const kmBalonGrubuGirdisi = z.object({
  id: kimlik.optional(),
  ad: z.string().trim().min(1).max(60),
  balonlar: z.array(z.number().int().positive().max(9999)).max(500),
});
export const kmGrupAtamasi = z.object({ operasyonId: kimlik, grup: z.string().trim().min(1).max(60) });
export const kmGruplarGovdesi = z.object({
  surum: z.number().int().positive().max(2147483647),
  gruplar: z.array(kmBalonGrubuGirdisi).max(100),
  atamalar: z.array(kmGrupAtamasi).max(200),
});
// 3848-1: matristen yazılan sınıf ve oluşturan operasyon. Liste resmin bütün tanımıdır: listede olmayan balonun tanımı kalkar.
// Balon numarayla tanınır; planSurum, taslak açıldıktan sonra plan (numaralar) değiştiyse tanımın başka ölçüye yazılmasını önler.
export const kmKarakteristikGirdisi = z.object({
  no: z.number().int().positive().max(9999),
  sinif: z.enum(KM_KARAKTERISTIK_SINIFLARI).nullable(),
  olusturanOperasyonId: kimlik.nullable(),
});
export const kmKarakteristiklerGovdesi = z.object({
  surum: z.number().int().positive().max(2147483647),
  planSurum: z.number().int().positive().max(2147483647),
  karakteristikler: z.array(kmKarakteristikGirdisi).max(500),
});
// 3848-3: kontrol planı tablosundan yazılan aşama ve tepki planları. Liste resmin bütün tanımıdır: listede olmayan balonun tepkisi kalkar.
// Balon numarayla tanınır; planSurum, taslak açıldıktan sonra plan değiştiyse tepkinin başka ölçüye yazılmasını önler.
export const kmTepkiGirdisi = z.object({ no: z.number().int().positive().max(9999), tepki: z.string().trim().min(1).max(300) });
export const kmKontrolTablosuGovdesi = z.object({
  surum: z.number().int().positive().max(2147483647),
  planSurum: z.number().int().positive().max(2147483647),
  asama: z.enum(KM_KONTROL_ASAMALARI).nullable(),
  tepkiler: z.array(kmTepkiGirdisi).max(500),
  // 3970 a: verilirse resmin bütün proses karakteristiği listesidir; verilmezse satırlar değişmez.
  prosesKarakteristikleri: z.array(kmProsesSatiri).max(500).optional(),
});

// 3998-4: kontrol planını yayınla; ekranda görülen tablo ve plan sürümüyle (arada değiştiyse 409).
export const kmKontrolPlaniYayinlaGovdesi = z.object({
  kontrolTablosuSurum: z.number().int().positive().max(2147483647),
  planSurum: z.number().int().positive().max(2147483647),
  // Değişiklik emri olmayan revizyon uyarısını gören kişi sürdürdü (4952).
  emirsizOnay: z.boolean().optional(),
});
export type KmKontrolPlaniYayinlaGovdesi = z.output<typeof kmKontrolPlaniYayinlaGovdesi>;

// 3970 a: parçanın PFMEA zincirleri kontrol planına canlı okunur (proses modülünden; yazılmaz). PFMEA yoksa ya da bağ kurulmamışsa null.
export const KM_PFMEA_ONCELIKLERI = ['yuksek', 'orta', 'dusuk'] as const;
export const kmPfmeaZinciri = z.object({
  zincirNo: z.number().int().positive(),
  opNo: z.number().int().nullable(),
  balonNo: z.number().int().positive().nullable(),
  hataTuru: z.string(),
  etki: z.string().nullable(),
  siddet: z.number().int().nullable(),
  neden: z.string().nullable(),
  onleme: z.string().nullable(),
  tespit: z.string().nullable(),
  oncelik: z.enum(KM_PFMEA_ONCELIKLERI).nullable(),
});
export const kmPfmeaKaynagi = z.object({
  surum: z.number().int(),
  yayinliRevizyon: z.number().int().nullable(),
  zincirler: z.array(kmPfmeaZinciri),
});
export const kmPfmeaCevabi = z.object({ pfmea: kmPfmeaKaynagi.nullable(), bagli: z.boolean() });
export const kmBalonlarGovdesi = z.object({ surum: z.number().int().positive().max(2147483647), balonlar: z.array(kmBalonGirdisi).max(500) });

// Tek balonun yeri planı yeniden yazmadan değişir (913 a): ölçü ve numara aynı kalır, resmin (planın) sürümü artmaz; balonun kendi sürümü
// başkasının aynı anda yaptığı değişikliği ezmemek içindir. Elle konan yer ile istenen yerleşim birlikte verilmez.
export const kmBalonYeriGovdesi = z.object({
  surum: z.number().int().positive().max(2147483647),
  yer: kmBalonYeri.nullable(),
  yerKipi: z.enum(KM_BALON_YER_KIPLERI).nullable(),
});
export const kmBalonCevabi = z.object({ balon: kmBalon });

// Numune planı parça ve operasyon başınadır; yeni plan sürümsüz (null), var olan planın sürümüyle yazılır.
export const kmStudyoPlanParametresi = z.object({ malzemeNo: kimlik, opNo: kimlik });
// operasyonId (4999): ekrandaki operasyon; ekran açıkken rota yeniden dizildiyse plan başka operasyona yazılmaz.
export const kmNumunePlaniGovdesi = z.object({
  surum: z.number().int().positive().max(2147483647).nullable(), kurallar: z.array(kmNumuneKurali).max(50),
  operasyonId: z.number().int().positive().max(2147483647).optional(),
});

export const kmOlcum = z.object({
  id: z.number().int(),
  balonId: z.number().int(),
  numuneId: z.number().int().nullable(),
  deger: sayiMetni.nullable(),
  nitel: z.enum(KM_NITEL_SONUCLAR).nullable(),
  uygun: z.boolean(),
  kaynak: z.enum(KM_OLCUM_KAYNAKLARI),
  parcaSayisi: z.number().int().nonnegative().nullable(),
  // Ölçülen parçanın adımdaki sırası ve bölünmüş işteki partisi; bilinmiyorsa boş (5682).
  parcaSirasi: z.number().int().positive().nullable(),
  parti: z.number().int().positive().nullable(),
  kisi: z.string().nullable(),
  zaman: zamanSemasi,
});
export const kmOlcumlerCevabi = z.object({ olcumler: z.array(kmOlcum) });

// Ölçüm girişi: balon başına ya sayısal değer ya nitel sonuç. Uygunluk sunucuda balonun sınırından hesaplanır.
const olcumGirdisi = z.object({
  balonId: kimlik,
  deger: z.string().trim().regex(/^-?\d{1,9}([.,]\d{1,6})?$/, 'Değer en çok altı ondalıklı bir sayı olmalı.').transform((d) => d.replace(',', '.')).optional(),
  nitel: z.enum(KM_NITEL_SONUCLAR).optional(),
  // Ölçü aletinin Kalibrasyon kimliği; bilinmiyorsa verilmez.
  aletId: kimlik.optional(),
}).refine((o) => (o.deger === undefined) !== (o.nitel === undefined), 'Her ölçüde ya değer ya geçer/geçmez verilir.');
export const kmOlcumGovdesi = z.object({
  uretimEmriId: kimlik,
  numuneId: kimlik.optional(),
  isEmriId: kimlik.optional(),
  parcaSayisi: z.number().int().nonnegative().max(2147483647).optional(),
  parcaSirasi: z.number().int().positive().max(2147483647).optional(),
  // Yalnız iş emriyle birlikte yazılır.
  parti: z.number().int().positive().max(2147483647).optional(),
  olcumler: z.array(olcumGirdisi).min(1).max(500),
});

export const kmNumune = z.object({
  id: z.number().int(),
  uretimEmriId: z.number().int(),
  opNo: z.number().int(),
  balonlar: z.array(z.number().int()),
  kritik: z.boolean(),
  neden: z.string(),
  parcaSayisi: z.number().int().nullable(),
  isteyen: z.string().nullable(),
  istendi: zamanSemasi,
  durum: z.enum(KM_NUMUNE_DURUMLARI),
  karar: z.object({ karar: z.enum(KM_NUMUNE_KARARLARI), not: z.string().nullable(), kisi: z.string().nullable(), zaman: zamanSemasi }).nullable(),
  olcumler: z.array(kmOlcum),
});
// Numune isteği: hangi emrin hangi operasyonunda hangi balonlar; neden kısa metindir (ilk parça, her 20 parça, operatör isteği).
export const kmNumuneIsteGovdesi = z.object({
  uretimEmriId: kimlik,
  opNo: kimlik,
  balonlar: z.array(kimlik).min(1).max(500),
  neden: z.string().trim().min(1).max(80),
  parcaSayisi: z.number().int().nonnegative().max(2147483647).optional(),
});
export const kmNumunelerCevabi = z.object({ numuneler: z.array(kmNumune) });
export const kmNumuneCevabi = z.object({ numune: kmNumune });
export const kmNumuneKarariGovdesi = z.object({
  karar: z.enum(KM_NUMUNE_KARARLARI),
  not: z.string().trim().min(1).max(500).nullish(),
  // 4877: ekranda görülen en yeni ölçü; arada yeni ölçü girildiyse karar yazılmaz.
  sonOlcumId: z.number().int().positive().max(2147483647).nullable().optional(),
});

export type KmBalon = z.output<typeof kmBalon>;
export type KmResim = z.output<typeof kmResim>;
export type KmNumuneKurali = z.output<typeof kmNumuneKurali>;
export type KmNumunePlani = z.output<typeof kmNumunePlani>;
export type KmIlkParcaKaynagiCevabi = z.output<typeof kmIlkParcaKaynagiCevabi>;
export type KmNumunePlaniGecmisiCevabi = z.output<typeof kmNumunePlaniGecmisiCevabi>;
export type KmStudyoParcaCevabi = z.output<typeof kmStudyoParcaCevabi>;
export type KmStudyoEsitlemeCevabi = z.output<typeof kmStudyoEsitlemeCevabi>;
export type KmPlanKopyalaGovdesi = z.input<typeof kmPlanKopyalaGovdesi>;
export type KmKarakteristiklerGovdesi = z.input<typeof kmKarakteristiklerGovdesi>;
export type KmKarakteristikSinifi = (typeof KM_KARAKTERISTIK_SINIFLARI)[number];
export type KmKontrolTablosuGovdesi = z.input<typeof kmKontrolTablosuGovdesi>;
export type KmProsesSatiri = z.output<typeof kmProsesSatiri>;
export type KmProsesKarakteristigi = z.output<typeof kmProsesKarakteristigi>;
export type KmPfmeaZinciri = z.output<typeof kmPfmeaZinciri>;
export type KmPfmeaKaynagi = z.output<typeof kmPfmeaKaynagi>;
export type KmPfmeaCevabi = z.output<typeof kmPfmeaCevabi>;
export type KmKontrolAsamasi = (typeof KM_KONTROL_ASAMALARI)[number];
export type KmStudyoOzeti = z.output<typeof kmStudyoOzeti>;
export type KmStudyoOzetleriCevabi = z.output<typeof kmStudyoOzetleriCevabi>;
export type KmResimEkleGovdesi = z.input<typeof kmResimEkleGovdesi>;
export type KmMerkezBelgesi = z.output<typeof kmMerkezBelgesi>;
export type KmMerkezBelgeleriCevabi = z.output<typeof kmMerkezBelgeleriCevabi>;
export type KmBalonGirdisi = z.output<typeof kmBalonGirdisi>;
export type KmBalonlarGovdesi = z.input<typeof kmBalonlarGovdesi>;
export type KmBalonGrubu = z.output<typeof kmBalonGrubu>;
export type KmBalonAyrintisi = z.output<typeof kmBalonAyrintisi>;
export type KmBalonAyrintisiGirdisi = z.output<typeof kmBalonAyrintisiGirdisi>;
export type KmOlcuBirimi = (typeof KM_OLCU_BIRIMLERI)[number];
export type KmGruplarGovdesi = z.input<typeof kmGruplarGovdesi>;
export type KmBalonYeriGovdesi = z.input<typeof kmBalonYeriGovdesi>;
export type KmBalonYerKipi = (typeof KM_BALON_YER_KIPLERI)[number];
export type KmNumunePlaniGovdesi = z.input<typeof kmNumunePlaniGovdesi>;
export type KmOlcum = z.output<typeof kmOlcum>;
export type KmOlcumlerCevabi = z.output<typeof kmOlcumlerCevabi>;
export type KmOlcumGovdesi = z.input<typeof kmOlcumGovdesi>;
export type KmOlcumVerisi = z.output<typeof kmOlcumGovdesi>;
export type KmNumune = z.output<typeof kmNumune>;
export type KmNumunelerCevabi = z.output<typeof kmNumunelerCevabi>;
export type KmNumuneKarari = (typeof KM_NUMUNE_KARARLARI)[number];
export type KmNumuneCevabi = z.output<typeof kmNumuneCevabi>;
export type KmNumuneIsteGovdesi = z.input<typeof kmNumuneIsteGovdesi>;
export type KmNumuneIstegi = z.output<typeof kmNumuneIsteGovdesi>;
export type KmNumuneKarariGovdesi = z.input<typeof kmNumuneKarariGovdesi>;
export type KmOlcumKaynagi = (typeof KM_OLCUM_KAYNAKLARI)[number];
