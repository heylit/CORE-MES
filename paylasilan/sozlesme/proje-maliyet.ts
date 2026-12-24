import { z } from 'zod';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';

export const projeMaliyetParametresi = z.object({ projeId: z.coerce.number<number>().int().positive() });

// Maliyet kalemleri ekranın kırılım sırasıyla.
export const MALIYET_KALEMLERI = ['malzeme', 'isleme', 'ayar', 'fason', 'iscilik', 'genel_gider', 'finansman'] as const;
export type MaliyetKalemi = (typeof MALIYET_KALEMLERI)[number];

// Tutarlar TRY, KDV hariç. null: bilinmiyor (girilmemiş fiyat, bağlanmamış kaynak); sıfır uydurulmaz.
const tutar = z.number().nullable();
const oran = z.number().nullable();

export const kalemSatiriSemasi = z.object({
  kalem: z.enum(MALIYET_KALEMLERI),
  plan: tutar,
  gerceklesen: tutar,
  // (gerçekleşen - bugüne kadarki plan) / bugüne kadarki plan; ikisinden biri yoksa ya da plan sıfırsa null.
  sapmaOrani: oran,
});

export const haftaNoktasiSemasi = z.object({
  // Haftanın pazartesisi.
  hafta: tarihSemasi,
  planBirikimli: z.number(),
  gerceklesenBirikimli: z.number(),
});

export const sapanIsEmriSemasi = z.object({
  isEmriId: z.number().int().positive(),
  emirNo: z.string(),
  opNo: z.number().int(),
  istasyonAd: z.string().nullable(),
  plan: z.number(),
  gerceklesen: z.number(),
  sapma: z.number(),
  // En çok sapan kalem; sapmanın nedeni olarak gösterilir.
  neden: z.enum(MALIYET_KALEMLERI),
});

// Ekranda uyarı satırı olarak çıkan eksik veri: bağlanmamış kaynak ya da girilmemiş fiyat.
export const EKSIK_VERILER = [
  'siparis_yok', 'kur_yok', 'is_emirleri_bagli_degil', 'fason_bagli_degil', 'birim_maliyet_eksik', 'genel_gider_orani_yok', 'talas_dusulmedi', 'faiz_yok', 'vade_yok', 'amortisman_dahil_degil', 'satirsiz_emir', 'butce_kuru_yok', 'is_emri_yok', 'plan_tarihi_yok', 'iscilik_plani_yok', 'fason_siparisi_yok',
] as const;
export type EksikVeri = (typeof EKSIK_VERILER)[number];

export const projeMaliyetCevabi = z.object({
  proje: z.object({ id: z.number().int().positive(), kod: z.string(), ad: z.string() }),
  siparis: z.object({
    id: z.number().int().positive(),
    no: z.string(),
    termin: tarihSemasi.nullable(),
    paraBirimi: z.string(),
    // Sipariş para birimiyle KDV hariç tutar; TRY karşılığı gelir alanındadır. Fiyat yetkisi yoksa null.
    tutar,
  }).nullable(),
  // siparisler.fiyat-oku: yoksa gelir, katkı, sapma, kâr riski ve ceza null döner (180, 200).
  fiyatGorunur: z.boolean(),
  // Hesap günü (tesis günü); kâr riski ve gecikme buna göredir.
  bugun: tarihSemasi,
  // Gelir TRY: faturalanan kısım fatura kuruyla, kalanı bugünün kuruyla (1398 a).
  gelir: tutar,
  // Faturalanan kısmın bugünün kuruyla değeri eksi fatura kuruyla değeri; gelire eklenmez, ayrı satırdır (1398 a). Fiyat yetkisi yoksa null.
  kurFarki: tutar,
  // 4897: siparişin satış faturalarından projenin payı, belge kuruyla TL ve KDV hariç, iadesi düşülmüş; iade o paydaki iade tutarı. Gelire ve
  // katkıya girmez. Fatura yoksa ikisi de null; iade yoksa iade null. Fiyat yetkisi yoksa null.
  faturalanan: tutar,
  // Fatura var ama projenin payı hesaplanamıyor (fiyatı, tutarı ya da adedi eksik kalem); faturası olmayan projede false.
  faturalananBilinmiyor: z.boolean(),
  iade: tutar,
  // 4370: projenin emirlerinde kalem miktarını aşan adet (gelire girmez, stokta kalır); fazla yoksa null. Adettir, fiyat yetkisi istemez.
  fazlaAdet: z.number().nonnegative().nullable(),
  // Proje bütçesi TRY (198 a; döviz bütçe bugünün kuruyla); girilmemişse hedef plan maliyetidir.
  butce: tutar,
  hedef: tutar,
  plan: tutar,
  gerceklesen: tutar,
  // Bugüne kadarki plan: bitmiş iş emrinin bütün planı, açık iş emrinin sağlam oranı kadarı.
  bugunePlan: tutar,
  kalanPlan: tutar,
  sapma: tutar,
  katkiPayi: tutar,
  // 4947 madde 24: süren projede yalnız işçiliğin planı bilinmiyorsa (katkiPayi null) gelirden işçilik dışındaki maliyet düşülmüş sayı.
  // Kâr riskine ve toplamlara girmez; gizli ayda ve fiyat yetkisi yokken null.
  iscilikHaricKatki: tutar,
  katkiOrani: oran,
  planlananKatkiOrani: oran,
  karRiski: z.object({
    // Tahmini bitişin sipariş termininden sonraki gün sayısı; bitiş tahmini yoksa null.
    gecikmeGunu: z.number().int().nullable(),
    // Günlük oran, yüzde (0,3 = %0,3).
    gunlukOran: z.number(),
    tutar,
    // Sipariş gecikme cezası (günlük yüzde x gün, tavanla); siparişte oran yoksa null.
    ceza: tutar,
  }),
  kalemler: z.array(kalemSatiriSemasi),
  haftalar: z.array(haftaNoktasiSemasi),
  sapanIsEmirleri: z.array(sapanIsEmriSemasi),
  // Toplamlara girmeyen kalemler (planı ya da gerçekleşeni bilinmeyen).
  eksikKalemler: z.array(z.enum(MALIYET_KALEMLERI)),
  eksikler: z.array(z.enum(EKSIK_VERILER)),
  // 2661 a: genel gider oranı gizli bir ayda (az kişili personel bileşeni) hesaplanan pay varsa true; o paydan türeyen bütün sayılar null
  // döner ve ekran "Gizli" yazar. Hesap gerçek oranla yapılmıştır.
  genelGiderGizli: z.boolean(),
  // 3384-c a: birim fiyatı bilinmeyen malzemeler (plan brüt ihtiyacı, yoksa gerçek sarf; stok biriminde). Fiyat taşımaz; ekran Logo son alış
  // önerisini stok koduyla ayrıca sorar. Eski cevapta yok.
  fiyatsizMalzemeler: z.array(z.object({
    malzemeNo: z.number().int(), stokKodu: z.string(), ad: z.string().nullable(), miktar: z.number(), birim: z.string().nullable(),
  })).optional(),
  // 4322 D3: telafi emirlerinin (hurda/red yeniden üretimi) payı; plan ve gerçekleşen toplamlara dahildir, burada ayrıca gösterilir.
  // Telafi emri yoksa null. Telafi emri gelire girmez (kaynak emrin sipariş satırı geliri taşır).
  telafi: z.object({ emirSayisi: z.number().int().positive(), plan: tutar, gerceklesen: tutar }).nullable(),
  ozet: z.lazy(() => maliyetOzetiSemasi),
}).strict();
export type ProjeMaliyetCevabi = z.output<typeof projeMaliyetCevabi>;
export type KalemSatiri = z.output<typeof kalemSatiriSemasi>;
export type SapanIsEmri = z.output<typeof sapanIsEmriSemasi>;


// 4947 madde 25 a: planlama maliyetin kendisini görmez, yalnız hedefin ne kadarının harcandığını görür. Tutar, hedef ve kalem adı taşımaz;
// strict, sonradan eklenen bir tutarın bu uçtan sızmasını önler.
export const HEDEF_YUZDESI_NEDENLERI = ['emir_yok', 'kur_yok', 'gizli', 'plan_eksik', 'hedef_yok', 'gerceklesen_eksik'] as const;
export type HedefYuzdesiNedeni = (typeof HEDEF_YUZDESI_NEDENLERI)[number];
export const hedefYuzdesiCevabi = z.object({
  yuzde: z.number().int().nonnegative().nullable(),
  // Harcanan hedefi geçti; %100 yazan proje de aşmış olabilir (yüzde aşağı yuvarlanır).
  asildi: z.boolean(),
  neden: z.enum(HEDEF_YUZDESI_NEDENLERI).nullable(),
}).strict();
export type HedefYuzdesiCevabi = z.output<typeof hedefYuzdesiCevabi>;

// --- Taban fotoğrafı (934, 936 a) ve üretim dışı masraf (911 b, 940 c) ---

// Taban: projenin plan maliyetinin elle alınan fotoğrafı. İlk taban gerekçesiz, her yenileme gerekçeli; eskiler geçmişte kalır.
export const tabanSemasi = z.object({
  sira: z.number().int().positive(),
  plan: tutar,
  kalemler: z.array(z.object({ kalem: z.enum(MALIYET_KALEMLERI), plan: tutar })),
  eksikKalemler: z.array(z.enum(MALIYET_KALEMLERI)),
  isEmriSayisi: z.number().int().positive(),
  gerekce: z.string().nullable(),
  kisiAd: z.string().nullable(),
  an: zamanSemasi,
  // Taban gizli oranlı ayda alındı: plan ve genel gider kalemi null (2661 a).
  genelGiderGizli: z.boolean(),
});
// Projeye bağlanabilen gider kategorileri (2599 a): yalnız projeye özel gider. Malzeme üretim maliyetine sarftan, işçilik saatten,
// kira ve enerji genel giderden girer; ikinci kez sayılmasın diye bağlanamaz. Faiz (finansman kalemi), vergi, kredi ve kur farkı da girmez.
export const PROJE_MASRAF_KATEGORILERI = ['lojistik', 'pazarlama', 'diger_gider'] as const;
export const masrafSatiriSemasi = z.object({
  id: z.number().int().positive(),
  belgeId: z.number().int().positive(),
  belgeNo: z.string().nullable(),
  belgeTarihi: tarihSemasi,
  kategori: z.string(),
  aciklama: z.string().nullable(),
  // KDV hariç TL. İptal edilen belge toplama girmez.
  tutarTl: z.number(),
  iptal: z.boolean(),
  // 2599 a öncesi kurulmuş, artık proje masrafı sayılmayan türde bağ (mal alımı, personel, kira, enerji): listede kalır, toplama girmez.
  sayilmaz: z.boolean(),
  gorevId: z.number().int().nullable(),
  kisiAd: z.string().nullable(),
  an: zamanSemasi,
});
export const maliyetOzetiSemasi = z.object({
  taban: tabanSemasi.nullable(),
  tabanGecmisi: z.array(tabanSemasi),
  masraflar: z.array(masrafSatiriSemasi),
  // İptal edilen ve sayılmayan türdeki bağ hariç.
  masrafToplami: z.number(),
  // Son gerçekleşen: üretim gerçekleşeni + bağlı masraf. Tahmini son: son gerçekleşen + kalan plan. Fark tahmini son - taban; taban yoksa null.
  sonGerceklesen: tutar,
  tahminiSon: tutar,
  fark: tutar,
});

export const tabanAlGovdesi = z.object({
  gerekce: z.string().trim().max(500, 'En çok 500 karakter.').nullish().transform((v) => (v === '' || v === undefined ? null : v)),
});
export const masrafBaglaGovdesi = z.object({
  belgeId: z.number().int().positive().max(2147483647),
  gorevId: z.number().int().positive().max(2147483647).nullish().transform((v) => v ?? null),
});
export const masrafParametresi = z.object({ bagId: z.coerce.number<number>().int().positive().max(2147483647) });
export const masrafSecenekleriSorgusu = z.object({ ara: z.string().trim().max(80).prefault('') });
export const masrafSecenegiSemasi = z.object({
  id: z.number().int().positive(),
  belgeNo: z.string().nullable(),
  belgeTarihi: tarihSemasi,
  kategori: z.string(),
  aciklama: z.string().nullable(),
  // Yalnız finans.maliyet-oku olana; öteki kullanıcıya null.
  tutarTl: z.number().nullable(),
});
export const masrafSecenekleriCevabi = z.object({ belgeler: z.array(masrafSecenegiSemasi) });
export const yazmaCevabi = z.object({ tamam: z.literal(true) });

export type Taban = z.output<typeof tabanSemasi>;
export type MasrafSatiri = z.output<typeof masrafSatiriSemasi>;
export type MaliyetOzeti = z.output<typeof maliyetOzetiSemasi>;
export type TabanAlGovdesi = z.input<typeof tabanAlGovdesi>;
export type MasrafBaglaGovdesi = z.input<typeof masrafBaglaGovdesi>;
export type MasrafSecenekleriCevabi = z.output<typeof masrafSecenekleriCevabi>;
