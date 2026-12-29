import { z } from 'zod';
import { surumSemasi } from '../surum.ts';
import { ayMi } from '../urun-kapasitesi.ts';
import { zamanSemasi } from '../zaman.ts';

// 5548: ürün kapasite planı. Sunucu talebi, yükü ve takvimi verir; sonucu (açık, darboğaz) ekran `#paylasilan/urun-kapasitesi.ts` ile bulur.
// Aylar bu aydan başlar, gösterilen on iki ayın sonuna kadar gelir. Bilinmeyen değer null'dır, sıfır uydurulmaz. Para ve müşteri taşımaz.
export const URUN_KAPASITESI_AY = 12;
export const URUN_KAPASITESI_EN_ILERI_AY = 24;
export const URUN_KAPASITESI_EN_GERI_AY = 12;
// Elle yazılan planın ve ona bağlanan siparişlerin en uzak ayı (bu ay dahil bu kadar ay).
export const URUN_PLANI_AY = 120;
export const AZAMI_PLAN_ADEDI = 9_999_999;

const KIMLIK = z.number().int().positive().max(2_147_483_647);
const SAYI = z.number().nonnegative();
const ay = z.string().refine(ayMi, 'Ay YYYY-AA olmalı.');

export const ETKINLIKLER = ['hedef', 'gerceklesen'] as const;
export const urunKapasitesiSorgusu = z.object({ ilkAy: ay.optional(), etkinlik: z.enum(ETKINLIKLER).optional() });

// Okuyanın yetkisinde olmayan kaynak; adedi 0 sayılmaz, ekran adıyla söyler.
export const GIZLI_KAYNAKLAR = ['siparis', 'emir', 'istasyon', 'kisi', 'rota'] as const;

const istasyon = z.object({
  id: KIMLIK,
  ad: z.string(),
  kaynak: z.enum(['makine', 'insan']),
  // Aktif tezgâh ya da istasyonu burası olan kişi sayısı; görülemiyorsa null.
  kaynakSayisi: z.number().int().nonnegative().nullable(),
  // Takvimi ya da vardiyası bilinmeyen kaynak; sıfırdan büyükse kapasite alt sınırdır.
  takvimsiz: z.number().int().nonnegative(),
  // Kapasite neden bilinmiyor; biliniyorsa null.
  neden: z.enum(['kaynak-yok', 'vardiya-yok', 'yetki']).nullable(),
  // Ay başına çalışma günü ve etkinlik uygulanmamış takvim dakikası (vardiya, tatil, planlı duruş, fazla mesai dahil).
  gun: z.array(z.number().int().nonnegative().nullable()),
  takvimDk: z.array(SAYI.nullable()),
  // Ay başına tezgâhların (kişide payıyla) çalıştığı günlerin toplamı ve tatil olmadığı hâlde çalışmadıkları Cumartesilerin toplamı.
  tezgahGun: z.array(SAYI.nullable()),
  bosCumartesi: z.array(SAYI.nullable()),
  // Etkinlik uygulanmış dakika (takvimDk x kullanılabilirlik).
  kapasiteDk: z.array(SAYI.nullable()),
  // İşleme dakikasının bölündüğü oran: hedefte istasyonun plan verimi, gerçekleşende performans x kalite.
  hizOrani: z.number().positive(),
  // Gerçekleşen istendiğinde ölçünün hâli; yetersizde ve kapsam dışında hedef oran kullanılmıştır. Hedefte null.
  olcum: z.enum(['olculdu', 'yetersiz', 'kapsam-disi']).nullable(),
  // Ölçünün dayandığı çalışma saati; ölçü okunmadıysa null.
  olcumSaat: SAYI.nullable(),
});

const operasyon = z.object({
  anahtar: z.string(),
  opNo: z.number().int(),
  ad: z.string(),
  // rota: ürünün bugünkü rotasında; alt: emrin içindeki alt parçanın işi; ek: rework, tamir ya da ek adım; eski: bugünkü rotada yok.
  tur: z.enum(['rota', 'alt', 'ek', 'eski']),
  istasyonId: KIMLIK.nullable(),
  fason: z.boolean(),
  terminGun: z.number().nullable(),
  // Rotadaki işleme ve hazırlık; bugünkü rotada olmayan işte emirlerden bulunan işleme dakikası.
  dkAdet: SAYI.nullable(),
  ayarDk: SAYI.nullable(),
  cevrimdeParca: z.number().int().positive(),
  // Bir ürünün etkinlik uygulanmış işleme dakikası.
  birimDk: SAYI.nullable(),
  // Teslim ayına göre ürün adedi ve istasyon dakikası (hazırlık dahil).
  adet: z.array(SAYI),
  yukDk: z.array(SAYI),
  suresizAdet: SAYI,
});

const planAyi = z.object({ ay, adet: SAYI, gelen: SAYI });
const urunPlani = z.object({
  surum: surumSemasi,
  yazan: z.string().nullable(),
  yazildi: zamanSemasi,
  // Yazıldığı hâl (geçmiş aylar bu aya katlanmış); boşsa plan siparişten gelene döndürülmüştür.
  aylar: z.array(planAyi),
  // Siparişin tesliminden sonraya planlanan adet: gösterilen aylarda ve toplam.
  gec: z.array(SAYI),
  gecToplam: SAYI,
  // Açık siparişi aşan yazılmış adet ve hiçbir aya planlanmamış sipariş.
  tahmin: SAYI,
  plansiz: SAYI,
  // Plan yazıldıktan sonra teslim ayına eklenen sipariş (yeni sipariş ya da termin değişikliği).
  eklenen: z.array(z.object({ ay, adet: SAYI })),
});

const urun = z.object({
  id: KIMLIK,
  kod: z.string().nullable(),
  ad: z.string().nullable(),
  // Ay başına üretim emri açık adet ve emri açılmamış sipariş adedi (teslim ayında).
  emirli: z.array(SAYI),
  acilmamis: z.array(SAYI),
  // İlk aya giren, teslimi önceki aylarda kalmış adet.
  gecikmis: SAYI,
  terminsiz: SAYI,
  // Son aydan sonraya kalan adet: hesapta yoktur.
  sonraki: SAYI,
  // Açılmamış adedin taslak emri duran kısmı.
  taslak: SAYI,
  // Siparişe bağlı olmayan taslak emirler: hesapta yoktur.
  elleTaslak: SAYI,
  rotasizEmir: SAYI,
  // Emri açılmamış adet var ama ürünün yürürlükte rotası yok.
  rotaYok: z.boolean(),
  // Alt parçası olan ürünün emri açılmamış adedi: alt parçaların yükü hesapta yoktur.
  altParcali: SAYI,
  serbestStok: z.number().nullable(),
  // Geçerli plan adedi ve siparişten gelen; adedi olan bütün aylar, gösterilen ayların sonrası dahil.
  aylik: z.array(planAyi),
  // Elle yazılmış plan; hiç yazılmadıysa ya da okuyan sipariş ve emirleri göremiyorsa null.
  plan: urunPlani.nullable(),
  oplar: z.array(operasyon),
});

export const urunKapasitesiCevabi = z.object({
  hesaplanan: z.string(),
  buAy: ay,
  ilkAy: ay,
  aylar: z.array(ay),
  etkinlik: z.enum(ETKINLIKLER),
  gerceklesenAcik: z.boolean(),
  kullanilabilirlik: z.number().positive().max(1),
  // Plan ayarında oran yok: programın varsayılanı kullanıldı.
  varsayilanOran: z.boolean(),
  gizli: z.array(z.enum(GIZLI_KAYNAKLAR)),
  stokGorunur: z.boolean(),
  yazabilir: z.boolean(),
  // Elle yazılmış plan var ama okuyan sipariş ve emirleri göremediği için uygulanmadı.
  planGizli: z.boolean(),
  istasyonlar: z.array(istasyon),
  urunler: z.array(urun),
});

const adet = z.number().min(0, 'Adet eksi olamaz.').max(AZAMI_PLAN_ADEDI, `Adet en çok ${AZAMI_PLAN_ADEDI.toLocaleString('tr-TR')} olur.`);
// Ürünün bütün planı tek seferde yazılır; boş liste siparişten gelene döndürür. `gelen` ekranın gösterdiği sipariş ve emir adedidir.
export const planAdediGovdesi = z.object({
  malzemeNo: KIMLIK,
  // İlk yazmada null.
  surum: surumSemasi.nullable(),
  aylar: z.array(z.object({ ay, adet, gelen: adet })).max(URUN_PLANI_AY).refine((l) => new Set(l.map((a) => a.ay)).size === l.length, 'Aynı ay iki kez yazılmış.'),
});
export const planAdediCevabi = z.object({ surum: surumSemasi });

export type PlanAdediGovdesi = z.input<typeof planAdediGovdesi>;
export type PlanAdediGirdisi = z.output<typeof planAdediGovdesi>;
export type PlanAdediCevabi = z.output<typeof planAdediCevabi>;
export type PlanAyi = z.output<typeof planAyi>;
export type UrunKapasitesiSorgusu = z.output<typeof urunKapasitesiSorgusu>;
export type UrunKapasitesiCevabi = z.output<typeof urunKapasitesiCevabi>;
export type KapasiteUrunu = z.output<typeof urun>;
export type KapasiteIstasyonu = z.output<typeof istasyon>;
export type KapasiteOperasyonu = z.output<typeof operasyon>;
export type Etkinlik = (typeof ETKINLIKLER)[number];
export type GizliKaynak = (typeof GIZLI_KAYNAKLAR)[number];
