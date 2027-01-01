import { z } from 'zod';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';
import { kararEtiketi } from './karar-etiketi.ts';
import { ondalikMetinSemasi } from '../ondalik.ts';
import { kayitIziSemasi } from '../kayit-izi.ts';
import { fasonParcaHaliSemasi } from './fason-parca-hali.ts';
import { dosyaOzeti } from './dosya.ts';
import { sifirOlabilirMiktar } from './stok.ts';
import { muayeneSatiriSemasi } from './kaynakta-muayene.ts';
import { hataliParcaSemasi } from './musteri-tedarikci.ts';
import { KURUL_KIPLERI } from './hatali-kurul-sabitleri.ts';
import { reworkIsi, reworkOnerisi } from './rework-onerisi.ts';
import { HATALI_KARARLARI, KALITE_KARARLARI, hataliKaydiSemasi } from './uretim-emirleri.ts';

// Kalite Merkezi değiştirilmeden çerçevede çalışır; kayıtları kendi biçimindedir ve TMI'de yorumlanmaz: olduğu gibi saklanır,
// olduğu gibi döner (Arkon kalıbı). Koleksiyon adları uygulamanındır (COLS ve ayarlar).
export const KALITE_MERKEZI_KOLEKSIYONLARI = [
  'ncr', 'capa', 'insp', 'dev', 'sup', 'frm', 'lot', 'tpl', 'spc', 'cizim', 'parca', 'kullanici', 'iz', 'belge', 'emir', 'bayrak',
  'settings', 'vir',
] as const;
export type KaliteMerkeziKoleksiyonu = (typeof KALITE_MERKEZI_KOLEKSIYONLARI)[number];

// 4024: VIR (müşteriden taviz ya da tamir onay talebi). Taslak kaydı dolduranındır; gönderme, müşteri kararı ve kapanış onay işlemidir.
export const KM_VIR_TASLAK = 'Taslak';
export const KM_VIR_KAPALI = 'Kapalı';
export const KM_VIR_DURUMLARI = [KM_VIR_TASLAK, 'Müşteride', 'Karar geldi', KM_VIR_KAPALI] as const;
export const KM_VIR_TALEPLERI = ['Olduğu gibi kullan', 'Tamir'] as const;
export const KM_VIR_KARARLARI = ['Onaylandı (olduğu gibi kullan)', 'Tamir onaylandı', 'Reddedildi (hurda)'] as const;
export type KmVirDurumu = (typeof KM_VIR_DURUMLARI)[number];
export type KmVirTalebi = (typeof KM_VIR_TALEPLERI)[number];
export type KmVirKarari = (typeof KM_VIR_KARARLARI)[number];

// Kimlik biçimi uygulamanın yerel sunucusundakiyle aynıdır (sunucu.py SAFE): kayıt ve dosya kimliği.
export const KM_KIMLIK_BICIMI = /^[A-Za-z0-9_\-.:@+~|]{1,200}$/;
const kimlik = z.string().regex(KM_KIMLIK_BICIMI, 'Kimlik biçimi geçersiz.');
const koleksiyon = z.enum(KALITE_MERKEZI_KOLEKSIYONLARI);
// Kayıt gövdesi uygulamanın JSON nesnesidir.
const govde = z.record(z.string(), z.unknown());

export const kmBelgeParametresi = z.object({ koleksiyon, kimlik });
export const kmDosyaParametresi = z.object({ kimlik });

// Değişiklik akışı: `sonra` sürümünden sonra değişen kayıtlar, sürüm sırasıyla. Silinen kaydın gövdesi null'dır. Kaydın
// sürümü, yazarken beklenen sürüm olarak geri gönderilir.
export const kmDegisiklikSorgusu = z.object({ sonra: z.coerce.number<number>().int().nonnegative().prefault(0) });
const kayitSurumu = z.number().int().positive();
// degisti: kaydın son yazılışı; listenin Arşiv süzgeci kapanış günü olmayan kayıtta buna bakar (5364).
const degisiklik = z.object({ koleksiyon: z.string(), kimlik: z.string(), govde: govde.nullable(), surum: kayitSurumu, degisti: zamanSemasi, iz: kayitIziSemasi.optional() });
export const kmDegisiklikCevabi = z.object({ surum: z.number().int().nonnegative(), degisiklikler: z.array(degisiklik) });

// Beklenen sürüm zorunludur: istemcinin gördüğü kayıt sürümü, kaydı yok (ya da silinmiş) biliyorsa null. Arada başkası
// yazdıysa ya da sildiyse yazma 409 alır, üzerine yazılmaz. Sürüm genel sayaçtandır (bigint), satır sürümü değildir.
const beklenen = { surum: kayitSurumu.nullable() };
// 5385: açık uygunsuzlukta hangi parçaların etkilendiği. anahtar, sunucunun sorduğu satırınkidir; boş bırakılan satır gönderilmez.
const etkilenenParca = z.object({
  anahtar: z.string().min(1).max(300),
  miktar: z.string().trim().regex(/^\d{1,11}(\.\d{1,3})?$/, 'Miktar en çok üç ondalıklı bir sayı olmalı (örnek: 12.5).'),
});
export const kmYazGovdesi = z.object({
  govde, ...beklenen,
  etkilenenParcalar: z.array(etkilenenParca).min(1).max(1000).refine((l) => new Set(l.map((x) => x.anahtar)).size === l.length, 'Her satır bir kez verilir.').optional(),
});
export const kmSilGovdesi = z.object(beklenen);
// Onay ucu: NCR kapanışı karantinadaki partiyi serbest bırakıyorsa ve partinin önceki konumu bilinmiyorsa hedef konum burada gelir.
// 320 a: kapanan NCR'nin parti başına serbest bıraktığı miktar; kalan red ve yerinde kalır. 5380: bırakılacak her partinin miktarı bildirilir.
const serbestMiktar = z.object({
  partiId: z.number().int().positive(),
  miktar: z.string().trim().regex(/^\d{1,11}(\.\d{1,3})?$/, 'Miktar en çok üç ondalıklı bir sayı olmalı (örnek: 12.5).'),
});
export const kmOnaylaGovdesi = kmYazGovdesi.extend({
  karantinaHedefKonumId: z.number().int().positive().nullish(),
  serbestMiktarlar: z.array(serbestMiktar).max(500).refine((l) => new Set(l.map((m) => m.partiId)).size === l.length, 'Her parti bir kez verilir.').optional(),
});
// Kapanışta serbest bırakılabilecek partiler. redMiktar: en çok bırakılabilecek (yoldaki teslime ayrılan ve başka kararla kırmızı olan düşülmüş; 5383).
// 4997: redin sayımda bulunan bölümü. onerilen: hazır yazılacak adet, redMiktar değilse. notlar: lotta kalacak ya da yeniden karar bekleyecek parça.
const karantinaPartisi = z.object({
  partiId: z.number().int(), lotNo: z.string().nullable(), redMiktar: z.string(), sayimdaBulunan: z.string().nullable(), onerilen: z.string().optional(), notlar: z.array(z.string()).optional(),
});
// kalan: bırakan ya da yeniden işleyen kararla kapanmış kaydın lotlarında kırmızı kalan parça ve nedeni, lot başına cümle.
export const kmKarantinaPartileriCevabi = z.object({ partiler: z.array(karantinaPartisi), kalan: z.array(z.string()).optional() });
// Aynı kararlarla kapanmış uygunsuzluklardan, kendi ayırdığı parçası hâlâ kırmızı duranlar.
export const kmKirmiziKalanlarCevabi = z.object({ kalanlar: z.array(z.object({ kimlik: z.string(), miktar: z.string() })) });
export type KmKirmiziKalanlarCevabi = z.output<typeof kmKirmiziKalanlarCevabi>;
// 5678: uygunsuzluğun ayırdığı ya da bıraktığı parçadan yerinde ve durumunda duranların etiketleri.
export const kmUygunsuzlukEtiketleriCevabi = z.object({ kayitlar: z.array(z.object({ kimlik: z.string(), etiketler: z.array(kararEtiketi) })) });
export type KmUygunsuzlukEtiketleriCevabi = z.output<typeof kmUygunsuzlukEtiketleriCevabi>;
// 5380: bırakılacak bir partinin miktarı bildirilmediyse ya da pencere açıkken değiştiyse kapanış yazılmaz, 409 ONAY_GEREKLI bu ayrıntıyla döner; kişi
// miktarları yazınca aynı istek `serbestMiktarlar` ile yinelenir. Liste boşsa bırakılacak parça kalmamıştır.
export const kmKarantinaSorusu = z.object({ karantinaPartileri: z.array(karantinaPartisi) });
export type KmKarantinaSorusu = z.output<typeof kmKarantinaSorusu>;
// 5385: lotta farklı durumda parça varsa kayıt yazılmaz, 409 ONAY_GEREKLI bu ayrıntıyla döner; kişi adetleri yazınca aynı istek `etkilenenParcalar`
// ile yinelenir. miktar: seçilecek adet; onceki: kaydın daha önce ayırdığı ve saydığı. hal: kirmizi için stok değişmez, yalnız kayda sayılır; yolda ve
// kendi (bu kayıtla ayrılmış) seçilemez. aciklama: lot (birden çoksa), yer ve kırmızının nedeni.
export const KM_ETKILENEN_HALLERI = ['serbest', 'sartli', 'karar_bekliyor', 'kirmizi', 'yolda', 'hatali', 'kendi'] as const;
export const kmEtkilenenSorusu = z.object({
  etkilenenParcalar: z.object({
    lotlar: z.array(z.string()), miktar: z.string(), onceki: z.string().nullable(), birim: z.string(),
    satirlar: z.array(z.object({ anahtar: z.string(), parca: z.string(), hal: z.enum(KM_ETKILENEN_HALLERI), aciklama: z.string(), enCok: z.string(), birim: z.string() })),
  }),
});
export type KmEtkilenenSorusu = z.output<typeof kmEtkilenenSorusu>;
export type KmKarantinaPartileriCevabi = z.output<typeof kmKarantinaPartileriCevabi>;
// Serbest bırakılacak konum seçimi: karantina, hurda, fason ve yolda dışındaki aktif konumlar.
export const kmKarantinaKonumlariCevabi = z.object({ konumlar: z.array(z.object({ id: z.number().int(), kod: z.string(), ad: z.string().nullable() })) });
// Genel yazma onay ve kapanış alanını değiştirmek isterse 403 bu `alan` ile döner; aynı gövde onay ucuna (`/onayla`) gider.
export type KmOnayReddiAlani = 'onay';
// Onaylı formun onayını geri alma: beklenen sürüm zorunludur (form o sürümde onaylı olmalı).
export const kmOnayGeriAlGovdesi = z.object({ surum: kayitSurumu });
export type KmOnayGeriAlGovdesi = z.input<typeof kmOnayGeriAlGovdesi>;
// Denetim bulgusunun DÖF'ünü kapatma: içerik gönderilmez, kapanan `surum`daki kayıttır.
export const kmDofKapatGovdesi = z.object({ surum: kayitSurumu, not: z.string().trim().min(1).max(1000).nullable() });
export type KmDofKapatGovdesi = z.output<typeof kmDofKapatGovdesi>;
export const kmSurumCevabi = z.object({ surum: z.number().int().nonnegative() });
// uyari: kapanan NCR partiyi serbest bırakamadıysa nedeni; açık NCR kaydedilince stokta istenen ayrılmadıysa nedeni (5399). bilgi: istenen
// ayrıldıysa ne ayrıldığı. İkisi tek satırdır; kayıt yazılmıştır.
export const kmOnaylaCevabi = kmSurumCevabi.extend({ uyari: z.string().optional(), bilgi: z.string().optional(), etiketler: z.array(kararEtiketi).optional() });
export type KmOnaylaCevabi = z.infer<typeof kmOnaylaCevabi>;

// Dosya içeriği ortak dosya deposuna (`/dosyalar`) yüklenir; bu uç onu uygulamanın dosya kimliğine bağlar.
export const kmDosyaBaglaGovdesi = z.object({ ozet: dosyaOzeti, ad: z.string().trim().min(1).max(200) });
export const kmDosyaCevabi = z.object({ kimlik: z.string(), ozet: z.string(), boyut: z.number().int().nonnegative(), tur: z.string() });
export const kmOzetCevabi = z.object({ acikUygunsuzluk: z.number().int().nonnegative() });
export const kmTamamCevabi = z.object({ tamam: z.literal(true) });

// Uygulamanın girişi TMI oturumudur (ayrı PIN yok). `kisiler` uygulamada rol verilecek etkin kişilerdir; yalnız yöneticiye dolu gelir.
const kmKisi = z.object({ id: z.number().int(), ad: z.string() });
// `onaylayabilir`: kişide onay işlemi var; uygulama "Onayı geri al" düğmesini yalnız ona gösterir (sunucu ayrıca denetler).
export const kmKimlikCevabi = z.object({ kisi: kmKisi, yonetici: z.boolean(), kisiler: z.array(kmKisi), onaylayabilir: z.boolean() });

// 236 a: tedarikçi onay durumunun sahibi Kalite Merkezi'dir; satın alma durumu firma kimliğiyle okur. Değerler uygulamanın seçenekleridir.
export const KM_TEDARIKCI_DURUMLARI = ['Onaylı', 'Şartlı onaylı', 'Aday', 'Askıda'] as const;
export type KmTedarikciDurumu = (typeof KM_TEDARIKCI_DURUMLARI)[number];
// Tedarikçi kaydının bağlanacağı firmalar: Müşteri-Tedarikçi'nin aktif tedarikçi firmaları. Kayıt `firmaId` alanında firma kimliğini tutar.
export const kmTedarikciFirmalariCevabi = z.object({
  firmalar: z.array(z.object({ id: z.number().int().positive(), kod: z.string().nullable(), ad: z.string() })),
});

// Tedarikçi başına hatalı parça oranı, son 12 ay (5579 ile aynı hesap). Adetle gelen lotu olmayan tedarikçi listede yoktur.
export const kmTedarikciHataliParcaCevabi = z.object({ firmalar: z.array(hataliParcaSemasi.extend({ firmaId: z.number().int().positive() })) });
export type KmTedarikciHataliParcaCevabi = z.output<typeof kmTedarikciHataliParcaCevabi>;

// İlk parça (FAI) kararı (229 a): emrin karar bekleyen sayımı onayda sağlama, retde redde geçer; `adet` geçen parça sayısıdır.
export const kmIlkParcaParametresi = z.object({ uretimEmriId: z.coerce.number<number>().int().positive() });
// isEmriId (744 a): kararın ait olduğu adım; iş emirsiz emirde verilmez.
// sonOlcumId (4877): ekranda görülen en yeni ölçü; arada yeni ölçü girildiyse karar yazılmaz.
// gerekce (4901): rette ve ölçüsü tam olmayan ilk parçanın onayında istenir; gerekip gerekmediğine sunucu karar verir.
export const kmIlkParcaGovdesi = z.object({
  karar: z.enum(KALITE_KARARLARI), isEmriId: z.number().int().positive().max(2147483647).nullish(), gerekce: z.string().trim().min(1).max(500).optional(),
  sonOlcumId: z.number().int().positive().max(2147483647).nullable().optional(),
});
export const KM_ILK_PARCA_OLCU_DURUMLARI = ['tam', 'eksik', 'sinirDisi', 'plansiz'] as const;
export type KmIlkParcaOlcuDurumu = (typeof KM_ILK_PARCA_OLCU_DURUMLARI)[number];
// uyari: karar yazıldı ama parçalar başka bir kararı bekliyor.
// 5678: etiketler: kararla durumu değişen parçanın basılacak etiketleri.
export const kmIlkParcaCevabi = z.object({ adet: z.number().int().nonnegative(), uyari: z.string().optional(), etiketler: z.array(kararEtiketi).optional() });

// 325 a: ilk parça kararı bekleyen açık emirler (karar bekleyen sayımı olanlar), 744 a ile adım başına. Karar yukarıdaki karar ucuyla verilir.
export const kmIlkParcaBekleyenCevabi = z.object({
  emirler: z.array(z.object({
    uretimEmriId: z.number().int().positive(), emirNo: z.string(), parcaNo: z.string(), parcaAd: z.string(),
    // 744 a: satır adım başınadır; iş emirsiz eski emirde ikisi de boş.
    isEmriId: z.number().int().positive().nullable(), opNo: z.number().int().positive().nullable(),
    adet: z.number().int().nonnegative(), kararBekleyenAdet: z.number().int().positive(),
    // 3755: emrin parça (çizim) revizyonu ("00"; seçilmemişte null) ve çizim belgesi; kalite resmi farklı revizyondaysa uyarı. İsteğe bağlı:
    // bu alandan önce yazılmış istemci verisi geçerli kalır.
    parcaRevizyonu: z.string().nullable().optional(), parcaCizimBelgeId: z.number().int().positive().nullable().optional(),
    resimUyarisi: z.string().nullable().optional(),
    // 4901: ilk parçanın ölçü durumu; olcen ölçüyü girenlerin adı. bekledigi: parçaları hangi karar kapatır.
    olcu: z.object({
      durum: z.enum(KM_ILK_PARCA_OLCU_DURUMLARI), beklenen: z.number().int().nonnegative(), girilen: z.number().int().nonnegative(),
      sinirDisi: z.number().int().nonnegative(), gerekceGerekli: z.boolean(), olcen: z.string().nullable(), sonOlcumId: z.number().int().nullable().optional(),
    }).optional(),
    bekledigi: z.enum(['ilk_parca', 'periyodik']).optional(),
  })),
});

// 326 a: kaydın geçmişi, yeniden eskiye. Her satır kaydın bir önceki hâlidir: sürümü, o hâli yazan kişi ve an, onun yerine yazan kişi
// ve an (silmeyi yapan da bir değiştirendir; satır veritabanında doğrudan silinmişse `degistiren` null). Geçmiş yalnız okunur.
export const KM_GECMIS_SINIRI = 50;
export const kmGecmisCevabi = z.object({
  surumler: z.array(z.object({
    surum: z.number().int().positive(), yazan: z.string().nullable(), yazildi: zamanSemasi, degistiren: z.string().nullable(), degisti: zamanSemasi, govde,
  })),
});

// 329 a: ölçü aletlerinin tek kaynağı Kalibrasyon modülüdür; uygulamanın cihaz listesi (`dev`) buradan salt okunur gelir. Her satır
// uygulamanın cihaz kaydı biçimindedir; kimlik, varsa aynı kodlu eski `dev` kaydının kimliğidir (ölçümlerin bağı kırılmaz).
export const kmOlcuAletleriCevabi = z.object({ cihazlar: z.array(z.object({ kimlik: z.string(), govde })) });

// 592 B1 c: iş emri ve siparişlerin sahibi Üretim emirleri, Satın alma ve Siparişler'dir; Kalite Merkezi onları okur, kendisi tutmaz.
// Liste açık kayıtlar ve Kalite Merkezi kayıtlarının bağlı olduğu kayıtlardır (594 a). Kimlik kaynağın önekiyle kaynağın kimliğidir
// (ue-12 üretim emri, sa-34 satın alma sipariş satırı, ms-5 müşteri siparişi); belge bağı bu kimlikle yazılır.
export const KM_EMIR_TIPLERI = ['İş emri', 'Satınalma siparişi', 'Müşteri siparişi'] as const;
export const KM_EMIR_KIMLIGI = /^(ue|sa|ms)-([1-9][0-9]{0,9})$/;
export const kmEmirKaynagi = z.object({
  kimlik: z.string().regex(KM_EMIR_KIMLIGI),
  no: z.string(),
  tip: z.enum(KM_EMIR_TIPLERI),
  acik: z.boolean(),
  // İş emrinin malzeme kartı; emirden ölçüm ekranı bununla açılır. Siparişte ve kartsız emirde null.
  malzemeNo: z.number().int().nullable(),
  // Parça numarası Malzemeler'in stok kodudur; satırda kart yoksa (müşteri siparişinin başlığı, kartsız kalem) null.
  parcaNo: z.string().nullable(),
  parcaAdi: z.string().nullable(),
  miktar: z.number().nullable(),
  termin: tarihSemasi.nullable(),
  // Satın almada tedarikçi, müşteri siparişinde müşteri firması; iş emrinde null.
  firmaId: z.number().int().nullable(),
  firmaAd: z.string().nullable(),
});
export const kmEmirKaynaklariCevabi = z.object({ emirler: z.array(kmEmirKaynagi) });

// 592 B2 a: parça numarası ve adı Malzemeler'dendir. Arama metniyle ya da kartın sayı kimlikleriyle (virgüllü) okunur.
export const kmParcaKaynaklariSorgusu = z.object({
  ara: z.string().trim().max(80).optional(),
  idler: z.string().regex(/^\d{1,10}(,\d{1,10}){0,199}$/).optional(),
  // 1993 a: Parçalar ve Resim ve modeller listesi her aktif mamul ve yarı mamulü gösterir; arama ve kimlik verilmezse geçerlidir.
  uretilen: z.literal('1').optional(),
});
export const kmParcaKaynagi = z.object({ malzemeNo: z.number().int().positive(), kod: z.string(), ad: z.string().nullable(), aktif: z.boolean() });
export const kmParcaKaynaklariCevabi = z.object({ parcalar: z.array(kmParcaKaynagi) });

// 592 B3 c: Kalite Merkezi'nin kendi tuttuğu eski iş emri ve parça kayıtlarından sahibinde karşılığı bulunanlar ve bulunmayanlar.
// Yalnız sayar ve listeler; silme ayrı onaydır.
export const kmEslesmeSayimiCevabi = z.object({
  emir: z.object({
    eslesen: z.number().int().nonnegative(),
    eslesmeyenler: z.array(z.object({ kimlik: z.string(), no: z.string().nullable(), tip: z.string().nullable() })),
  }),
  parca: z.object({
    eslesen: z.number().int().nonnegative(),
    eslesmeyenler: z.array(z.object({ kimlik: z.string(), parcaNo: z.string().nullable() })),
  }),
});

export type KmDegisiklikCevabi = z.output<typeof kmDegisiklikCevabi>;
export type KmOlcuAletleriCevabi = z.output<typeof kmOlcuAletleriCevabi>;
export type KmYazGovdesi = z.input<typeof kmYazGovdesi>;
export type KmSilGovdesi = z.input<typeof kmSilGovdesi>;
export type KmOnaylaGovdesi = z.input<typeof kmOnaylaGovdesi>;
export type KmSurumCevabi = z.output<typeof kmSurumCevabi>;
export type KmDosyaCevabi = z.output<typeof kmDosyaCevabi>;
export type KmOzetCevabi = z.output<typeof kmOzetCevabi>;
export type KmKimlikCevabi = z.output<typeof kmKimlikCevabi>;
export type KmTedarikciFirmalariCevabi = z.output<typeof kmTedarikciFirmalariCevabi>;
export type KmKarantinaKonumlariCevabi = z.output<typeof kmKarantinaKonumlariCevabi>;
export const KM_GKK_MADDE_SONUCLARI = ['uygun', 'uygun_degil', 'bakilmadi'] as const;
export const KM_GKK_OLCUM_SINIRI = 40;
const kisaMetin = (en: number) => z.string().trim().max(en).nullish().transform((d) => (d ? d : null));
const maddeSonucu = z.enum(KM_GKK_MADDE_SONUCLARI);
// GKK ve hatalı parça incelemesinin ölçüm satırları aynı tablodur.
const olcumSatiri = z.object({
  ad: z.string().trim().min(1).max(40), istenen: kisaMetin(40), olculen: kisaMetin(40),
  alt: kisaMetin(20).optional(), ust: kisaMetin(20).optional(), sonuc: maddeSonucu.optional(),
});
const kmFormOlcumleri = z.array(olcumSatiri).max(KM_GKK_OLCUM_SINIRI);
// GKK satırı ölçü aletini de taşır. Alet kayıt anının kopyasıdır: sonra silinse ya da kalibre edilse eski kayıt ve PDF aynı okunur.
export const KM_ALET_KALIBRASYONLARI = ['gecerli', 'gecmis', 'bilinmiyor'] as const;
const kmGkkOlcumleri = z.array(olcumSatiri.extend({
  alet: z.object({
    id: z.string().trim().min(1).max(80), kod: z.string().trim().max(40), ad: z.string().trim().max(120), kalibrasyon: z.enum(KM_ALET_KALIBRASYONLARI),
  }).strict().nullable().optional(),
})).max(KM_GKK_OLCUM_SINIRI);
// Kaç adet ölçülmesi gerektiği (hesap) ile kaçının ölçüldüğü (kişinin yazdığı) ayrı durur.
const kmGkkNumunePlani = z.object({
  seviye: z.string().trim().max(10), aql: z.string().trim().max(10), sikilik: z.string().trim().max(20),
  planAdet: z.number().int().positive().nullable(), olculenAdet: z.number().int().positive().nullable(),
}).strict();
// Sahte parça kontrolü: kimyasal bileşim, sertlik, iletkenlik. Değerler metindir ("<0,01", "kalan" yazılabilir); sayı olmayan değer sonuç
// üretmez, sonucu kişi seçer. `kart` sunucuda yazılır: aynı kart ve kalitenin sınırları sonraki kontrole hazır gelir.
export const KM_GKK_ELEMENT_SINIRI = 12;
const dogrulamaOrtak = { sekil: kisaMetin(60), sonuc: maddeSonucu };
const kmGkkTekDeger = z.object({ birim: kisaMetin(20), alt: kisaMetin(20), ust: kisaMetin(20), olculen: kisaMetin(20), ...dogrulamaOrtak }).strict();
const kmGkkDogrulama = z.object({
  kart: z.object({ id: z.number().int(), kalite: z.string().nullable(), standart: z.string().nullable() }).strict().nullable().optional(),
  kimya: z.object({
    standart: kisaMetin(120),
    elementler: z.array(z.object({ ad: z.string().trim().min(1).max(20), alt: kisaMetin(20), ust: kisaMetin(20), sertifika: kisaMetin(20), olculen: kisaMetin(20) }).strict()).max(KM_GKK_ELEMENT_SINIRI),
    ...dogrulamaOrtak,
  }).strict().nullable(),
  sertlik: kmGkkTekDeger.nullable(),
  iletkenlik: kmGkkTekDeger.nullable(),
}).strict();

// 4694: hatalı parçanın incelemesi (kök neden, bulgu, ölçümler). Her kaydediş yeni satırdır; beklenenSira ekrandaki son satırdır:
// araya başkası yazdıysa kayıt reddedilir. Fotoğraf belge kaydıdır (bağı `hatali`), burada yoktur.
export const HATALI_KOK_NEDENLERI = ['takim', 'tezgah', 'program', 'baglama', 'malzeme', 'operasyon', 'olcum', 'belirlenemedi'] as const;
export type HataliKokNedeni = (typeof HATALI_KOK_NEDENLERI)[number];
export const kmHataliIncelemeGovdesi = z.object({
  beklenenSira: z.number().int().min(0),
  kokNeden: z.enum(HATALI_KOK_NEDENLERI).nullable(),
  bulgu: z.string().trim().max(2000, 'Bulgu en çok 2000 karakter olur.').nullish().transform((d) => (d ? d : null)),
  olcumler: kmFormOlcumleri,
}).strict();

// Hatalı parça kararı (1034, 1038 a): terminalde ayrılan parçaya kalite rework, hurda ya da red der; karar aynı işlemde uygunsuzluk
// (NCR) kaydı açar. NCR kimliğini istemci verir; numara verilmezse sunucu sayacından alınır (ekrandaki liste eskiyse numara çakışırdı);
// ciddiyet uygulamanın listesidir.
export const KM_CIDDIYETLER = ['Kritik', 'Majör', 'Minör'] as const;
export const kmHataliParametresi = z.object({ kayitId: z.coerce.number<number>().int().positive().max(2147483647) });
export const kmHataliKararGovdesi = z.object({
  karar: z.enum(HATALI_KARARLARI),
  ncrKimlik: kimlik,
  ncrNo: z.string().trim().min(1, 'NCR numarası zorunlu.').max(40).optional(),
  ciddiyet: z.enum(KM_CIDDIYETLER),
  not: z.string().trim().max(500, 'Gerekçe en çok 500 karakter olur.').nullish().transform((d) => (d ? d : null)),
  // 4694: formdaki kaydedilmemiş inceleme kararla aynı işlemde yazılır; kısa yoldan (terminal) verilen kararda yoktur.
  inceleme: kmHataliIncelemeGovdesi.optional(),
  // 5453: yalnız rework'te; kalitenin planlamaya önerdiği iş.
  onerilenIs: reworkIsi.optional(),
  // 4877: kararın yazılacağı adet; verilmezse kaydın tamamı. beklenenAdet ekranda görülen adettir, kayıttaki farklıysa hiçbir şey yazılmaz.
  adet: z.number().int().positive('Adet 1 ya da daha büyük olmalı.').max(2147483647).optional(),
  beklenenAdet: z.number().int().positive().max(2147483647).optional(),
}).strict().refine((g) => g.adet === undefined || g.beklenenAdet !== undefined, { path: ['beklenenAdet'], message: 'Kısmi kararda ekranda görülen adet de gönderilir.' });
// kalan: kısmi karardan sonra kararını bekleyen kayıt ve adedi; bütün adede karar verildiyse null.
export const kmHataliKararCevabi = z.object({
  kayit: hataliKaydiSemasi, uyari: z.string().nullable(),
  // 4877: Durdur ve Uyar'da karar ve uygunsuzluk kaydı son imzayla yazılır; o zamana dek numara yoktur.
  ncrNo: z.string().nullable(),
  // 5453: rework planlama onayına düştü; karar ve uygunsuzluk kaydı onayda yazılır.
  oneri: reworkOnerisi.nullable().optional(),
  kurul: z.object({ id: z.number().int().positive(), bekleyenler: z.array(z.string()) }).nullable(),
  kalan: z.object({ kayitId: z.number().int().positive(), adet: z.number().int().positive() }).nullable().optional(),
});
// inceleniyor: kayda en az bir inceleme yazılmış.
export const kmHataliSatiri = hataliKaydiSemasi.extend({ inceleniyor: z.boolean().optional() });
export const kmHataliBekleyenCevabi = z.object({ kayitlar: z.array(kmHataliSatiri) });
const kmBenzerHata = z.object({ kayit: z.number().int(), adet: z.number().int(), sonZaman: zamanSemasi.nullable() });
const kmSecenek = z.object({ id: z.number().int().positive(), ad: z.string() });
export const kmHataliIncelemeCevabi = z.object({
  kayit: hataliKaydiSemasi,
  // Aynı lottan kalan sağlamların bugünkü lotu ve adedi; eski akışta ya da adet bilinmezse null (uydurulmaz).
  saglam: z.object({ lotNo: z.string(), adet: z.number().int().nullable() }).nullable(),
  // Formda hazır gelen ölçülecekler: hammaddede kartın ölçüleri, parçada teknik resmin balonları.
  hazirOlculer: z.array(z.object({ ad: z.string(), deger: z.string(), alt: z.string().nullable(), ust: z.string().nullable() })),
  // Bu kayıttan önceki 90 gün: aynı parçanın aynı operasyonu; aynı makine ve aynı neden (makine bilinmiyorsa null).
  benzer: z.object({ parcaOperasyon: kmBenzerHata, makineNeden: kmBenzerHata.nullable() }),
  // Eskiden yeniye bütün kaydedişler; formda sonuncusu açılır.
  incelemeler: z.array(z.object({
    sira: z.number().int().positive(), kokNeden: z.enum(HATALI_KOK_NEDENLERI).nullable(), bulgu: z.string().nullable(), olcumler: kmFormOlcumleri,
    kisiAd: z.string().nullable(), zaman: zamanSemasi,
  })),
  ncrNo: z.string().nullable(),
  // 5453: kaydın bütün rework önerileri, eskiden yeniye; seçenekler yalnız karar verilmemişken dolar.
  oneriler: z.array(reworkOnerisi).optional(),
  reworkSecenekleri: z.object({ sablonlar: z.array(kmSecenek), operasyonlar: z.array(kmSecenek) }).nullable().optional(),
  // 4877: majör ve kritikte imzalar sürerken ne olacağı, karar başına (ayar).
  kurulKipleri: z.record(z.enum(HATALI_KARARLARI), z.enum(KURUL_KIPLERI)),
});

// Giriş kontrolü (1246; 1251 a, 1252, 1253 a): kartı GKK isteyen satın alma kabulü karantinaya karar bekliyor girer. Emre bağlı
// olmayan lotun GKK'sı burada verilir: kabul ve hatalı miktar; ikisi de karantinadaki karar bekleyeni kapatır. Kabul serbest olur ve
// kabul alanına geçer; hatalı karantinada red kalır, kalite kararını bekler. Hatalının kararı (üretimdeki Hatalı gibi) NCR açar:
// kabul serbest, şartlı kabul şartlı bırakır, red tedarikçiye iade çıkışı yazar.
export const KM_GIRIS_DURUMLARI = ['gkk_bekliyor', 'karar_bekliyor', 'kapandi'] as const;
export const KM_GIRIS_KARARLARI = ['kabul', 'sartli_kabul', 'red'] as const;
export type KmGirisKarari = (typeof KM_GIRIS_KARARLARI)[number];
// 4892: müşteri iadesinin hatalı adedine verilen kararlar; bir iadeye birden çok karar yazılır.
export const KM_IADE_KARARLARI = ['kabul', 'sartli_kabul', 'yeniden_isle', 'hurda', 'geri_gonder'] as const;
export type KmIadeKarari = (typeof KM_IADE_KARARLARI)[number];
const kmIadeKararSatiri = z.object({
  id: z.number().int(), asama: z.enum(['karar', 'yeniden_kontrol']), karar: z.enum(KM_IADE_KARARLARI).nullable(), miktar: ondalikMetinSemasi.nullable(),
  saglam: ondalikMetinSemasi.nullable(), hatali: ondalikMetinSemasi.nullable(), irsaliyeNo: z.string().nullable(), not: z.string().nullable(),
  kisiAd: z.string().nullable(), zaman: zamanSemasi,
});
export type KmIadeKararSatiri = z.output<typeof kmIadeKararSatiri>;
// 3118: GKK türü kartın türünden gelir (paylasilan/gkk-sablonlari.ts): varsayılan formu ve numaranın {TUR} alanını seçer.
export const KM_GKK_TURLERI = ['hammadde', 'yari_mamul', 'mamul', 'sarf'] as const;
export type KmGkkTuru = (typeof KM_GKK_TURLERI)[number];
export const KM_GKK_SERI_SINIRI = 500;
// 3118 v3: kontrol listesi Formlar'daki düzenlenebilir GKK şablonundan gelir; kayıt şablonun o anki halini (kod, revizyon, bölüm,
// madde ve alan metni) yanıtlarla birlikte saklar, şablon sonra değişse de eski GKK aynı okunur. Sunucu şablonu bilmez, yapıyı doğrular.
// Seri numaraları yalnız bu kayıttadır; stoğa seri açılmaz (mal kabulde seri tutulmuyor).
export const kmGkkKontrolu = z.object({
  sablon: z.object({ kod: z.string().trim().min(1).max(20), rev: z.string().trim().max(10), ad: z.string().trim().max(120) }).strict(),
  bolumler: z.array(z.object({
    baslik: z.string().trim().max(120),
    maddeler: z.array(z.object({ metin: z.string().trim().min(1).max(200), sonuc: maddeSonucu }).strict()).max(40),
    alanlar: z.array(z.object({ etiket: z.string().trim().min(1).max(120), deger: z.string().trim().max(2000) }).strict()).max(40),
  }).strict()).max(20),
  // 4645: ölçüm formun içindedir (ayrı muayene açılmaz). Kartın ölçüleri ve elle eklenen karakteristikler; alt/üst sınır sayıysa sonuç
  // istemcide sınırdan çıkar, değilse elle seçilir. alt, üst ve sonuç 4645'ten önceki kayıtta yoktur (sonuç yoksa okunmaz, uydurulmaz).
  olcumler: kmGkkOlcumleri,
  numunePlani: kmGkkNumunePlani.nullable().optional(),
  dogrulama: kmGkkDogrulama.nullable().optional(),
  islemler: z.array(z.object({ ad: z.string().trim().min(1).max(80), sonuc: maddeSonucu })).max(40),
  seriler: z.array(z.object({ no: z.string().trim().min(1).max(40), hatali: z.boolean() })).max(KM_GKK_SERI_SINIRI),
}).strict();
export type KmGkkKontrolu = z.output<typeof kmGkkKontrolu>;
export type KmGkkDogrulama = z.output<typeof kmGkkDogrulama>;
export type KmGkkOlcumAleti = NonNullable<KmGkkKontrolu['olcumler'][number]['alet']>;
export type KmFormOlcumu = z.output<typeof kmFormOlcumleri>[number];
export type KmHataliIncelemeGovdesi = z.input<typeof kmHataliIncelemeGovdesi>;
export type KmHataliIncelemeYazisi = z.output<typeof kmHataliIncelemeGovdesi>;
export type KmHataliIncelemeCevabi = z.output<typeof kmHataliIncelemeCevabi>;
export type KmHataliSatiri = z.output<typeof kmHataliSatiri>;
export const kmGirisKaydi = z.object({
  malKabulSatirId: z.number().int(),
  gkkNo: z.string().nullable(),
  gkkTuru: z.enum(KM_GKK_TURLERI),
  malKabulNo: z.string(),
  // 4892: müşteriden dönen parça; tedarikçisi ve satın alma siparişi yoktur. Eski sunucu göndermez.
  iade: z.boolean().optional(),
  // Asıl lot, kontrol edilen lot değildir: parçanın sevk edildiği lottur. asilLotEldeki: o lottan depoda duran miktar. Bilinmeyen alan null.
  iadeBilgisi: z.object({
    musteriAdi: z.string().nullable(), neden: z.string(), aciklama: z.string().nullable(), sevkZamani: zamanSemasi.nullable(), irsaliyeNo: z.string().nullable(),
    siparisNo: z.string().nullable(), emirNo: z.string().nullable(), asilLot: z.string().nullable(), asilLotEldeki: ondalikMetinSemasi.nullable(), ncrNo: z.string().nullable(),
  }).nullable().optional(),
  // Hatalının adetli kararı; giriş kontrolü verilmemiş iadede ve iade olmayan satırda null.
  iadeKarari: z.object({ bekleyen: ondalikMetinSemasi, yenidenIslenen: ondalikMetinSemasi, ozet: z.string().nullable(), satirlar: z.array(kmIadeKararSatiri) }).nullable().optional(),
  zaman: zamanSemasi,
  malzemeId: z.number().int(),
  malzemeKod: z.string().nullable(),
  malzemeAd: z.string().nullable(),
  birim: z.string().nullable(),
  partiId: z.number().int(),
  partiEtiketi: z.string().nullable(),
  sertifikaVar: z.boolean(),
  // 5472: reddedilip kabulü kalkmış parça yeniden girildiyse önceki kabulün bilgisi; yalnız kontrolü verilmemiş satırda. Eski sunucu göndermez.
  yenidenGiris: z.string().nullable().optional(),
  tedarikciAdi: z.string().nullable(),
  siparisNo: z.string().nullable(),
  miktar: ondalikMetinSemasi,
  durum: z.enum(KM_GIRIS_DURUMLARI),
  kabulMiktar: ondalikMetinSemasi.nullable(),
  hataliMiktar: ondalikMetinSemasi.nullable(),
  gkkKisiAd: z.string().nullable(),
  gkkZaman: zamanSemasi.nullable(),
  karar: z.enum(KM_GIRIS_KARARLARI).nullable(),
  ncrNo: z.string().nullable(),
  kararKisiAd: z.string().nullable(),
  kararZaman: zamanSemasi.nullable(),
  not: z.string().nullable(),
  // 4589: listede satın alma bağı ve kartın özü; siparişsiz girişte talep alanları boş. Eski sunucu göndermez.
  talepNo: z.string().nullable().optional(),
  talepEden: z.string().nullable().optional(),
  projeEmir: z.string().nullable().optional(),
  kartTuru: z.string().nullable().optional(),
  // 5676: listede ve GKK formunda dolar. irsaliyeNo malı getirenin belge numarasıdır; parcaNo gelen parçanın, hammaddede iş emrinin yapacağı parçanın numarasıdır.
  irsaliyeNo: z.string().nullable().optional(),
  olcu: z.string().nullable().optional(),
  parcaNo: z.string().nullable().optional(),
  emirNo: z.string().nullable().optional(),
  projeKodu: z.string().nullable().optional(),
  musteriAdi: z.string().nullable().optional(),
  istenenSertifikalar: z.array(z.string()).optional(),
  sablonKodu: z.string().nullable().optional(),
  // 4829: karar bekleyen lotun siparişteki karşılığı (iadeSonucu bununla sorar); siparişsizde ve kapanmışta boş. yenisiBeklenir verilmiş
  // Red kararının cevabıdır; sorulmadıysa boş.
  iadeLotu: z.object({
    siparisMiktari: ondalikMetinSemasi, siparisNeti: ondalikMetinSemasi, lotNeti: ondalikMetinSemasi, lotStogu: ondalikMetinSemasi, birim: z.string(), engel: z.string().nullable(),
  }).nullable().optional(),
  yenisiBeklenir: z.boolean().nullable().optional(),
});
export type KmGirisKaydi = z.output<typeof kmGirisKaydi>;
// 4590: GKK formundaki talep ve sipariş bilgisi (satın alma modülünden, fiyatsız). Kabul sınırı talep kaleminin daraltmasıdır.
export const kmGkkTalepBilgisi = z.object({
  talepId: z.string(),
  talepNo: z.string(),
  baslik: z.string().nullable(),
  talepEden: z.string().nullable(),
  birim: z.string().nullable(),
  oncelik: z.string().nullable(),
  ihtiyacTarihi: tarihSemasi.nullable(),
  projeEmir: z.string().nullable(),
  talepNotu: z.string().nullable(),
  kalemAd: z.string(),
  kalemOzellik: z.string().nullable(),
  kalemKategori: z.string().nullable(),
  kalemAciklama: z.string().nullable(),
  talepMiktari: ondalikMetinSemasi.nullable(),
  talepBirimi: z.string().nullable(),
  kabulSiniri: z.string().nullable(),
  siparisNo: z.string().nullable(),
  siparisTarihi: tarihSemasi.nullable(),
  beklenenTeslim: tarihSemasi.nullable(),
  siparisMiktari: ondalikMetinSemasi.nullable(),
  parcaRevizyonu: z.string().nullable(),
  siparisNotu: z.string().nullable(),
});
export type KmGkkTalepBilgisi = z.output<typeof kmGkkTalepBilgisi>;
// 4590: malzeme kartının dolu bütün alanları (ad, değer) sırasıyla; sipariş anındaki kopya varsa ondandır.
export const kmGkkKartAlani = z.object({ ad: z.string(), deger: z.string() });
// 3809: fason dönüşünün GKK'sı, fason adımı (emir ve OP) başına; aynı adımın birden çok dönüşü tek satırda birikir, son mal kabul no
// gösterilir. Miktarlar dönen kartın stok birimindedir; karar adetle verilir. gkkAdimi yoksa (3809 öncesi emir) karar yalnız stoğu değiştirir.
export const KM_FASON_GKK_SONUCLARI = ['serbest', 'sartli', 'red'] as const;
export const kmFasonGkkSatiri = z.object({
  fasonIsEmriId: z.number().int(),
  uretimEmriId: z.number().int(),
  emirNo: z.string(),
  opNo: z.number().int(),
  parcaNo: z.string(),
  parcaAd: z.string(),
  firmaAdi: z.string().nullable(),
  malzemeKod: z.string().nullable(),
  malzemeAd: z.string().nullable(),
  birim: z.string().nullable(),
  gelen: ondalikMetinSemasi,
  bekleyen: ondalikMetinSemasi,
  // Adet karşılığı (adet başına miktar bulunamazsa null; karar verilemez).
  gelenAdet: z.number().int().nullable(),
  bekleyenAdet: z.number().int().nullable(),
  // 4825: aynı adımdan red dönen adet; bu karara girmez, uygunsuzluk kaydı bekler.
  redDonenAdet: z.number().int().nullable().optional(),
  sonZaman: zamanSemasi,
  malKabulNo: z.string().nullable(),
  gkkAdimi: z.boolean(),
  // 5455: dönen parçanın hangi operasyondan çıktığı.
  parcaHali: fasonParcaHaliSemasi.optional(),
  // 5676: son dönüşün irsaliyesi, kartın ölçüsü, işin projesi ve müşterisi.
  irsaliyeNo: z.string().nullable().optional(),
  olcu: z.string().nullable().optional(),
  projeKodu: z.string().nullable().optional(),
  musteriAdi: z.string().nullable().optional(),
});
export type KmFasonGkkSatiri = z.output<typeof kmFasonGkkSatiri>;
// 3809: kaynağında muayene görevi: fason adımı firmaya gitmiş, muayene bekleyen parçası var.
export const kmKaynaktaMuayeneSatiri = z.object({
  muayeneIsEmriId: z.number().int(),
  fasonIsEmriId: z.number().int(),
  uretimEmriId: z.number().int(),
  emirNo: z.string(),
  opNo: z.number().int(),
  parcaNo: z.string(),
  parcaAd: z.string(),
  firmaAdi: z.string().nullable(),
  gonderilen: z.number().int(),
  // 5529: gönderilenden onaylanan ve reddedilen düşülür; kısım kısım gönderimde gönderilenden azdır.
  bekleyen: z.number().int(),
  ilkGidis: zamanSemasi,
  sureSaat: z.string().nullable(),
  zorunlu: z.array(z.string()),
  eksik: z.array(z.string()),
  yuklenen: z.number().int(),
});
export type KmKaynaktaMuayeneSatiri = z.output<typeof kmKaynaktaMuayeneSatiri>;
export const kmGirisBekleyenCevabi = z.object({
  kayitlar: z.array(kmGirisKaydi),
  fason: z.array(kmFasonGkkSatiri),
  kaynakta: z.array(kmKaynaktaMuayeneSatiri),
  // 5526: rotada tanımlı kaynağında muayeneler; `kaynakta` tanımsız eski adımlardır. İsteğe bağlı: sunucu her zaman yazar.
  muayeneler: z.array(muayeneSatiriSemasi).optional(),
});
export const kmFasonParametresi = z.object({ isEmriId: z.coerce.number<number>().int().positive().max(2147483647) });
const tamAdet = z.number().int('Adet tam sayıdır.').min(0).max(1_000_000);
// Tek kararda üç sonucun adedi birlikte yazılır (aynı işlem); toplam en az bir adettir ve bekleyeni aşamaz (sunucu denetler).
export const kmFasonGkkKararGovdesi = z.object({
  serbest: tamAdet.default(0),
  sartli: tamAdet.default(0),
  red: tamAdet.default(0),
  not: z.string().trim().max(500, 'Not en çok 500 karakter olur.').nullish().transform((d) => (d ? d : null)),
}).strict().refine((g) => g.serbest + g.sartli + g.red > 0, { message: 'Karar adedi sıfırdan büyük olmalı.', path: ['serbest'] });
export type KmFasonGkkKararGovdesi = z.input<typeof kmFasonGkkKararGovdesi>;
export const kmFasonGkkKararCevabi = z.object({ bekleyenAdet: z.number().int(), adimKapandi: z.boolean(), acikKaldi: z.string().nullable(), uyari: z.string().optional(), etiketler: z.array(kararEtiketi).optional() });
export type KmFasonGkkKararCevabi = z.output<typeof kmFasonGkkKararCevabi>;
// 4477: emir sayfasında fason adımının GKK özeti: karar bekleyen, serbest, şartlı, red adet ve son kararın kişisi ve zamanı. Adet başına
// miktar bulunamazsa adetler null (uydurulmaz).
export const kmFasonGkkOzetiCevabi = z.object({
  bekleyenAdet: z.number().int().nullable(), serbest: z.number().int().nullable(), sartli: z.number().int().nullable(), red: z.number().int().nullable(),
  // 4825: GKK kararı olmayan bölümler: fasondan red dönen ve uygunsuzluğu "kullan" diye kapanıp serbest kalan.
  redDonen: z.number().int().nullable().optional(), ncrSerbest: z.number().int().nullable().optional(),
  son: z.object({ kisiAd: z.string().nullable(), zaman: z.string() }).nullable(),
});
export type KmFasonGkkOzetiCevabi = z.output<typeof kmFasonGkkOzetiCevabi>;
// 5529: bekleyen, onaylayanın ekranda gördüğü adettir; bu arada değiştiyse onay yazılmaz.
export const kmKaynaktaMuayeneOnayGovdesi = z.object({ saglam: tamAdet, red: tamAdet, bekleyen: tamAdet.optional() }).strict();
export type KmKaynaktaMuayeneOnayGovdesi = z.input<typeof kmKaynaktaMuayeneOnayGovdesi>;
export const kmKaynaktaMuayeneOnayCevabi = z.object({ uretimEmriId: z.number().int() });
// 3809: Yapılan sekmesindeki fason GKK kararları (hareket başına; en yeni üstte).
export const kmFasonGkkKarari = z.object({
  uretimEmriId: z.number().int(),
  emirNo: z.string().nullable(),
  opNo: z.number().int(),
  sonuc: z.enum(KM_FASON_GKK_SONUCLARI),
  miktar: ondalikMetinSemasi,
  kisiAd: z.string().nullable(),
  zaman: zamanSemasi,
  // 5676
  parcaNo: z.string().nullable().optional(),
  projeKodu: z.string().nullable().optional(),
  musteriAdi: z.string().nullable().optional(),
  firmaAdi: z.string().nullable().optional(),
  // 5678: kararın parçası karardaki yerinde ve durumunda duruyorsa etiketi.
  etiket: kararEtiketi.nullable().optional(),
});
export type KmFasonGkkKarari = z.output<typeof kmFasonGkkKarari>;
export const kmGirisParametresi = z.object({ malKabulSatirId: z.coerce.number<number>().int().positive().max(2147483647) });
// 3117: kapanan GKK'lar (Yapılan listesi); gün aralığı GKK zamanına göredir, ikisi de dahil; en yeni üstte, en çok
// KM_GIRIS_KAYIT_SINIRI satır (sınıra değince `sinirda`).
export const KM_GIRIS_KAYIT_SINIRI = 500;
export const kmGirisKayitlariSorgusu = z.object({ baslangic: tarihSemasi, bitis: tarihSemasi }).strict()
  .refine((s) => s.baslangic <= s.bitis, { message: 'Başlangıç bitişten sonra olamaz.', path: ['baslangic'] });
export const kmGirisKayitlariCevabi = z.object({ kayitlar: z.array(kmGirisKaydi), fason: z.array(kmFasonGkkKarari), sinirda: z.boolean() });
export type KmGirisKayitlariCevabi = z.output<typeof kmGirisKayitlariCevabi>;
// Kayıtlar listesinin sunucudan gelen satırları: biten giriş kontrolleri (satın alma, müşteri iadesi, fason) ve kararı verilmiş hatalı parçalar.
// Yalnız liste satırı kadar alan; ayrıntı kaydın kendi ucundadır. Tür başına en çok KM_KARAR_OZETI_SINIRI satır, son karar üstte; kesilen tür
// `kesilen`dedir.
export const KM_KARAR_OZETI_SINIRI = 5000;
export const KM_KARAR_OZETI_TURLERI = ['giris', 'fason', 'hatali'] as const;
export const kmGirisOzeti = kmGirisKaydi.pick({
  malKabulSatirId: true, gkkNo: true, malKabulNo: true, malzemeKod: true, malzemeAd: true, birim: true, partiEtiketi: true, tedarikciAdi: true, siparisNo: true, miktar: true,
  kabulMiktar: true, hataliMiktar: true, gkkKisiAd: true, karar: true, ncrNo: true, kararKisiAd: true, kararZaman: true,
}).extend({
  iade: z.boolean(), musteriAdi: z.string().nullable(), gkkZaman: zamanSemasi,
  iadeKarari: z.object({ ozet: z.string().nullable(), satirlar: z.array(kmIadeKararSatiri.pick({ karar: true, miktar: true, saglam: true })) }).nullable(),
});
export const kmFasonOzeti = kmFasonGkkKarari.extend({ parcaNo: z.string().nullable(), parcaAd: z.string().nullable() });
export const kmHataliOzeti = z.object({
  id: z.number().int().positive(), uretimEmriId: z.number().int().positive(), emirNo: z.string(), parcaNo: z.string(), parcaAd: z.string(), opNo: z.number().int(), lotNo: z.string().nullable(), neden: z.string(),
  adet: z.number().int().positive(), karar: z.enum(HATALI_KARARLARI), kararKisiAd: z.string().nullable(), kararZamani: zamanSemasi, ncrKimlik: z.string().nullable(),
});
export const kmKararOzetleriCevabi = z.object({
  girisler: z.array(kmGirisOzeti), fason: z.array(kmFasonOzeti), hatalilar: z.array(kmHataliOzeti), kesilen: z.array(z.enum(KM_KARAR_OZETI_TURLERI)),
});
export type KmGirisOzeti = z.output<typeof kmGirisOzeti>;
export type KmFasonOzeti = z.output<typeof kmFasonOzeti>;
export type KmHataliOzeti = z.output<typeof kmHataliOzeti>;
export type KmKararOzetleriCevabi = z.output<typeof kmKararOzetleriCevabi>;
export const kmGirisKararGovdesi = z.object({
  karar: z.enum(KM_GIRIS_KARARLARI),
  ncrKimlik: kimlik,
  ncrNo: z.string().trim().min(1, 'NCR numarası zorunlu.').max(40).optional(),
  ciddiyet: z.enum(KM_CIDDIYETLER),
  not: z.string().trim().max(500, 'Gerekçe en çok 500 karakter olur.').nullish().transform((d) => (d ? d : null)),
  // 4829: iade edilenin yenisi beklenir mi. Siparişe bağlı Red'de zorunludur (sunucu denetler), başka kararda gönderilmez.
  yenisiBeklenir: z.boolean().optional(),
}).strict().refine((g) => g.karar === 'red' || g.yenisiBeklenir === undefined, { message: 'Yenisi beklenir yalnız red kararında seçilir.', path: ['yenisiBeklenir'] });
// 3118: GKK ve isteğe bağlı olarak hatalının kararı tek istekte yazılır (Kısmi kabul, Şartlı kabul, Ret aynı sayfada); karar
// verilmezse hatalı Karar bekleyen'e düşer (1252). Sonuç adı miktar ve karardan çıkar, ayrı tutulmaz.
export const kmGirisGkkGovdesi = z.object({
  kabul: sifirOlabilirMiktar,
  hatali: sifirOlabilirMiktar,
  not: z.string().trim().max(500, 'Not en çok 500 karakter olur.').nullish().transform((d) => (d ? d : null)),
  kontrol: kmGkkKontrolu.nullish().transform((d) => d ?? null),
  karar: kmGirisKararGovdesi.nullish().transform((d) => d ?? null),
}).strict();
// 4892: iadenin hatalı adedine karar. Gerekçe her satırda zorunludur (şartlı kabulde şarttır); irsaliye yalnız geri göndermede yazılır.
export const KM_IADE_KARAR_SATIRI_SINIRI = 10;
export const kmIadeKarariGovdesi = z.object({
  satirlar: z.array(z.object({
    karar: z.enum(KM_IADE_KARARLARI),
    miktar: sifirOlabilirMiktar.refine((d) => Number(d) > 0, 'Miktar sıfırdan büyük olmalı.'),
    not: z.string().trim().min(1, 'Gerekçe yazılır.').max(500, 'Gerekçe en çok 500 karakter olur.'),
    irsaliyeNo: z.string().trim().max(60, 'İrsaliye no en çok 60 karakter olur.').nullish().transform((d) => (d ? d : null)),
  }).strict().superRefine((s, b) => {
    if (s.karar === 'geri_gonder' && s.irsaliyeNo === null) b.addIssue({ code: 'custom', path: ['irsaliyeNo'], message: 'Müşteriye geri göndermede irsaliye no yazılır.' });
    if (s.karar !== 'geri_gonder' && s.irsaliyeNo !== null) b.addIssue({ code: 'custom', path: ['irsaliyeNo'], message: 'İrsaliye no yalnız müşteriye geri göndermede yazılır.' });
  })).min(1, 'En az bir karar satırı yazılır.').max(KM_IADE_KARAR_SATIRI_SINIRI),
  ciddiyet: z.enum(KM_CIDDIYETLER),
}).strict();
export const kmIadeYenidenKontrolGovdesi = z.object({
  saglam: sifirOlabilirMiktar,
  hatali: sifirOlabilirMiktar,
  not: z.string().trim().max(500, 'Not en çok 500 karakter olur.').nullish().transform((d) => (d ? d : null)),
}).strict();
const sonSinir = z.object({ birim: z.string().nullable(), alt: z.string().nullable(), ust: z.string().nullable() });
// Malzeme kartı ve lotun GKK'da görünen ayrıntısı (salt okuma; kartta yoksa null ya da boş dizi).
export const kmGirisAyrintisi = z.object({
  kartTuru: z.string().nullable(),
  // Şablon seçimi için kartın tür kodu (hammadde, yarimamul, mamul, sarf...).
  kartTuruKodu: z.string().nullable(),
  // Kayıttan önce gösterilen numara örneği (Sistem Ayarları'ndaki kalıp, birinci sırayla; sayaç tüketilmez).
  gkkNoBicimi: z.string(),
  cinsi: z.string().nullable(),
  kalite: z.string().nullable(),
  form: z.string().nullable(),
  durum: z.string().nullable(),
  yuzey: z.string().nullable(),
  standartlar: z.array(z.string()),
  tolerans: z.string().nullable(),
  istenenSertifikalar: z.array(z.string()),
  mensei: z.string().nullable(),
  olculer: z.array(z.object({ ad: z.string(), deger: z.string() })),
  resimNo: z.string().nullable(),
  revizyon: z.string().nullable(),
  islemler: z.array(z.string()),
  dokumNo: z.string().nullable(),
  tedarikciPartiNo: z.string().nullable(),
  sertifikaNo: z.string().nullable(),
  kontrol: kmGkkKontrolu.nullable(),
  // 4590: talep, kartın tam föyü ve kart siparişten sonra değişti mi. Eski sunucu göndermez.
  talep: kmGkkTalepBilgisi.nullable().optional(),
  kart: z.array(kmGkkKartAlani).optional(),
  kartSiparistenSonraDegisti: z.boolean().optional(),
  // 5677: malın kullanılacağı iş ve parçası. kritik: parçanın kontrol planında kritik ölçü var mı; anahtarSayisi: KK sınıfındaki ölçüler. Plan yoksa ikisi de null.
  kunye: z.object({
    irsaliyeTarihi: tarihSemasi.nullable(), musteriSiparisNo: z.string().nullable(), parcaAdi: z.string().nullable(), parcaRev: z.string().nullable(),
    kritik: z.boolean().nullable(), anahtarSayisi: z.number().int().nullable(),
  }).optional(),
  // Aynı kart ve kalitenin son kabul edilmiş kontrolündeki sınırlar; hiç yoksa null. Ölçülen değer ve sertifika değeri gelmez.
  sonSinirlar: z.object({
    gkkNo: z.string().nullable(),
    kimya: z.array(z.object({ ad: z.string(), alt: z.string().nullable(), ust: z.string().nullable() })),
    sertlik: sonSinir.nullable(), iletkenlik: sonSinir.nullable(),
  }).nullable().optional(),
});
export type KmGirisAyrintisi = z.output<typeof kmGirisAyrintisi>;
// 5678: etiketler, kararla kullanıma açılan kısmın basılacak etiketidir; yalnız kararın cevabında gelir.
export const kmGirisCevabi = z.object({ kayit: kmGirisKaydi, ayrinti: kmGirisAyrintisi, etiketler: z.array(kararEtiketi).optional() });
// 4588: GKK formu PDF'i; bos=1 GKK verilmiş satırda da boş formu basar.
export const kmGirisPdfSorgusu = z.object({ bos: z.enum(['1']).optional() }).strict();
// 5677: türün boş formu; kayıt istemez, içinde gerçek veri yoktur.
export const kmGkkBosFormParametresi = z.object({ sablon: z.string().trim().min(1).max(20) });
export type KmGirisBekleyenCevabi = z.output<typeof kmGirisBekleyenCevabi>;
export type KmGirisGkkGovdesi = z.input<typeof kmGirisGkkGovdesi>;
export type KmGirisKararGovdesi = z.input<typeof kmGirisKararGovdesi>;
export type KmGirisCevabi = z.output<typeof kmGirisCevabi>;
export type KmGirisGkkIstegi = z.output<typeof kmGirisGkkGovdesi>;
export type KmGirisKararIstegi = z.output<typeof kmGirisKararGovdesi>;
export type KmIadeKarariGovdesi = z.input<typeof kmIadeKarariGovdesi>;
export type KmIadeKarariIstegi = z.output<typeof kmIadeKarariGovdesi>;
export type KmIadeYenidenKontrolGovdesi = z.input<typeof kmIadeYenidenKontrolGovdesi>;
export type KmIadeYenidenKontrolIstegi = z.output<typeof kmIadeYenidenKontrolGovdesi>;

export type KmIlkParcaBekleyenCevabi = z.output<typeof kmIlkParcaBekleyenCevabi>;
export type KmGecmisCevabi = z.output<typeof kmGecmisCevabi>;
export type KmIlkParcaCevabi = z.output<typeof kmIlkParcaCevabi>;
export type KmIlkParcaGovdesi = z.input<typeof kmIlkParcaGovdesi>;
export type KmEmirTipi = (typeof KM_EMIR_TIPLERI)[number];
export type KmEmirKaynagi = z.output<typeof kmEmirKaynagi>;
export type KmEmirKaynaklariCevabi = z.output<typeof kmEmirKaynaklariCevabi>;
export type KmParcaKaynagi = z.output<typeof kmParcaKaynagi>;
export type KmParcaKaynaklariCevabi = z.output<typeof kmParcaKaynaklariCevabi>;
export type KmEslesmeSayimiCevabi = z.output<typeof kmEslesmeSayimiCevabi>;
export type KmHataliKararGovdesi = z.input<typeof kmHataliKararGovdesi>;
export type KmHataliKararYazisi = z.output<typeof kmHataliKararGovdesi>;
export type KmHataliKararCevabi = z.output<typeof kmHataliKararCevabi>;
export type KmHataliBekleyenCevabi = z.output<typeof kmHataliBekleyenCevabi>;
