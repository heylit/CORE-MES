import { z } from 'zod';
import { secilenFirmaKodu } from './ayarlar.ts';
import { kayitIziSemasi } from '../kayit-izi.ts';
import { listeCevapSemasi, listeSorguAlanlari } from '../liste.ts';
import { ondalikMetinSemasi } from '../ondalik.ts';
import { beklenenSurum, surumSemasi } from '../surum.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';
import { formCevabiSemasi, rfqFormlariSemasi } from './siparisler-rfq-formu.ts';
import { TOPLANTI_DURUMLARI } from './toplanti-sabitleri.ts';
import { SATIR_EN_COK, miktarSemasi, paraBirimiSemasi } from './siparisler.ts';

// ---- Satış RFQ (3829): müşterinin teklif isteği; ön teknik değerlendirme ve GO/NO-GO'dan sonra teklife döner ----
// Satın almadaki "teklif isteği" (tedarikçiye) ayrı kavramdır; ekranda hep "Satış RFQ" yazılır.

// Durumlar kurgudadır (3829 KURGU 2); teklife-dondu dilim 4'te açılır.
export const RFQ_DURUMLARI = ['taslak', 'degerlendirmede', 'karar-bekliyor', 'go', 'teklife-dondu', 'no-go', 'beklemede', 'iptal'] as const;
export const rfqDurumuSemasi = z.enum(RFQ_DURUMLARI);
export type RfqDurumu = z.output<typeof rfqDurumuSemasi>;

const istege = (azami: number) =>
  z.string().trim().max(azami, `En çok ${azami} karakter.`).nullish().transform((m) => (m ? m : null));

export const rfqKalemiGovdesi = z.object({
  // 4001-8: var olan kalemin kimliği; kalem yerinde güncellenir (değerlendirme notu ve yapılabilirliği kalır). Yeni kalemde boş.
  id: z.number().int().positive().nullish().transform((i) => i ?? null),
  malzemeNo: z.number().int().positive().nullish().transform((m) => m ?? null),
  tanim: z.string().trim().min(1, 'Kalem tanımı zorunlu.').max(200, 'En çok 200 karakter.'),
  miktar: miktarSemasi,
  birim: z.string().trim().max(40, 'En çok 40 karakter.').nullish().transform((b) => (b ? b : null)),
  // 3902: müşterinin yıllık ihtiyacı ve parti miktarı; bilinmiyorsa boş.
  yillikAdet: miktarSemasi.nullish().transform((m) => m ?? null),
  partiMiktari: miktarSemasi.nullish().transform((m) => m ?? null),
});

const rfqAlanlari = {
  firmaId: z.number().int().positive(),
  // Kendi firma kodumuz (3399 a gibi): yalnız açılışta okunur, numara bu kodla verilir.
  firmaKodu: secilenFirmaKodu.optional(),
  // Müşterinin kendi RFQ numarası (3902 madde 6 b): zorunlu; kendi numaramız kayıtta otomatik verilir.
  musteriRfqNo: z.string().trim().min(1, 'Müşteri RFQ numarası zorunlu.').max(60, 'En çok 60 karakter.'),
  konu: z.string().trim().min(1, 'Konu zorunlu.').max(200, 'En çok 200 karakter.'),
  ilgiliKisi: istege(120),
  istenenTarih: tarihSemasi.nullish().transform((t) => t ?? null),
  sonTarih: tarihSemasi.nullish().transform((t) => t ?? null),
  paraBirimi: paraBirimiSemasi.prefault('TRY'),
  aciklama: istege(1000),
  kalemler: z.array(rfqKalemiGovdesi).min(1, "RFQ'da en az bir kalem olmalı.").max(SATIR_EN_COK, `RFQ'da en çok ${SATIR_EN_COK} kalem olabilir.`),
};

export const rfqEkleGovdesi = z.object(rfqAlanlari);
// RFQ yalnız taslakken düzenlenir; kalemler bütün olarak yeniden yazılır.
export const rfqGuncelleGovdesi = z.object({ ...rfqAlanlari, ...beklenenSurum });
export const rfqIptalGovdesi = z.object({
  neden: z.string().trim().min(1, 'İptal nedeni zorunlu.').max(500, 'En çok 500 karakter.'),
  ...beklenenSurum,
});

export const rfqListesiSorgusu = z.object({
  ...listeSorguAlanlari(['no', 'durum', 'firma', 'musteriRfqNo', 'kalem', 'son', 'olusturma']),
  ara: z.string().trim().max(80).optional(),
  durum: rfqDurumuSemasi.optional(),
});

// ---- Dilim 3: ön teknik değerlendirme ve GO / NO-GO ----
export const BASLIK_DURUMLARI = ['uygun', 'risk', 'engel'] as const;
export const baslikDurumuSemasi = z.enum(BASLIK_DURUMLARI);
export const DEGERLENDIRME_BASLIKLARI = ['geometri', 'tezgah', 'malzeme', 'fason', 'kalite', 'takim'] as const;
export type DegerlendirmeBasligi = (typeof DEGERLENDIRME_BASLIKLARI)[number];
export const YAPILABILIRLIKLER = ['yapilabilir', 'sartli', 'yapilamaz'] as const;
export const ONERILER = ['go', 'sartli', 'no-go'] as const;
export const NO_GO_NEDENLERI = ['teknik', 'kapasite', 'termin', 'malzeme', 'ticari', 'musteri-riski', 'diger'] as const;
export type NoGoNedeni = (typeof NO_GO_NEDENLERI)[number];

const notAlani = istege(500);
const baslikGovdesi = z.object({ durum: baslikDurumuSemasi.nullish().transform((d) => d ?? null), not: notAlani });
const sureSemasi = (asgari: 'pozitif' | 'sifir') =>
  z.string().trim().regex(/^\d{1,8}([.,]\d{1,2})?$/, 'Dakika: en çok 2 ondalık.').transform((m) => m.replace(',', '.'))
    .refine((m) => (asgari === 'pozitif' ? Number(m) > 0 : Number(m) >= 0), asgari === 'pozitif' ? "Sıfırdan büyük olmalı." : 'Eksi olamaz.')
    .nullish().transform((m) => m ?? null);

// Değerlendirme taslak gibi parça parça yazılır; "bitir" eksiksiz olmasını ister (kural kurallar.ts'te).
export const rfqDegerlendirmeGovdesi = z.object({
  basliklar: z.object(Object.fromEntries(DEGERLENDIRME_BASLIKLARI.map((b) => [b, baslikGovdesi])) as Record<DegerlendirmeBasligi, typeof baslikGovdesi>),
  kalemler: z.array(z.object({
    id: z.number().int().positive(),
    yapilabilirlik: z.enum(YAPILABILIRLIKLER).nullish().transform((y) => y ?? null),
    not: notAlani,
  })).max(SATIR_EN_COK),
  cevrimDk: sureSemasi('pozitif'),
  hazirlikDk: sureSemasi('sifir'),
  oneri: z.enum(ONERILER).nullish().transform((o) => o ?? null),
  acikSorular: istege(2000),
  ...beklenenSurum,
});
export const rfqSurumGovdesi = z.object({ ...beklenenSurum });
// 4001-2 a: ön teknik değerlendirme ve ön teknik formu tek kartta, tek kayıtla yazılır (ikisi aynı işlemde; biri kalıp öteki düşmez).
export const rfqOnTeknikYazGovdesi = z.object({
  degerlendirme: rfqDegerlendirmeGovdesi.omit({ surum: true }),
  cevaplar: z.record(z.string().max(40), formCevabiSemasi),
  ...beklenenSurum,
});
export const rfqBekletGovdesi = z.object({
  not: z.string().trim().min(1, 'Neyin beklendiğini yazın.').max(500, 'En çok 500 karakter.'),
  ...beklenenSurum,
});
export const rfqKararGovdesi = z.object({
  karar: z.enum(['go', 'no-go']),
  neden: z.enum(NO_GO_NEDENLERI).nullish().transform((n) => n ?? null),
  aciklama: istege(1000),
  ...beklenenSurum,
});
export const rfqYenidenDegerlendirGovdesi = z.object({
  gerekce: z.string().trim().min(1, 'Gerekçe zorunlu.').max(1000, 'En çok 1000 karakter.'),
  ...beklenenSurum,
});

const baslikSemasi = z.object({ durum: baslikDurumuSemasi.nullable(), not: z.string().nullable() });
export const rfqDegerlendirmeSemasi = z.object({
  basliklar: z.object(Object.fromEntries(DEGERLENDIRME_BASLIKLARI.map((b) => [b, baslikSemasi])) as Record<DegerlendirmeBasligi, typeof baslikSemasi>),
  cevrimDk: ondalikMetinSemasi.nullable(),
  hazirlikDk: ondalikMetinSemasi.nullable(),
  oneri: z.enum(ONERILER).nullable(),
  acikSorular: z.string().nullable(),
  yazan: z.string().nullable(),
  guncelleme: zamanSemasi,
});
export const rfqKararSemasi = z.object({
  karar: z.enum(['go', 'no-go']),
  neden: z.enum(NO_GO_NEDENLERI).nullable(),
  aciklama: z.string().nullable(),
  veren: z.string().nullable(),
  zaman: zamanSemasi,
});

export const rfqKalemiSemasi = z.object({
  id: z.number().int(),
  sira: z.number().int(),
  malzemeNo: z.number().int().nullable(),
  malzemeKodu: z.string().nullable(),
  tanim: z.string(),
  birim: z.string().nullable(),
  miktar: ondalikMetinSemasi,
  yillikAdet: ondalikMetinSemasi.nullable(),
  partiMiktari: ondalikMetinSemasi.nullable(),
  yapilabilirlik: z.enum(YAPILABILIRLIKLER).nullable(),
  degerlendirmeNotu: z.string().nullable(),
});

export const rfqSemasi = z.object({
  id: z.number().int(),
  no: z.string(),
  // 3902 öncesi açılan RFQ'da yoktur.
  musteriRfqNo: z.string().nullable(),
  durum: rfqDurumuSemasi,
  firmaId: z.number().int(),
  firmaAd: z.string().nullable(),
  firmaKodu: z.string().nullable(),
  konu: z.string(),
  ilgiliKisi: z.string().nullable(),
  istenenTarih: tarihSemasi.nullable(),
  sonTarih: tarihSemasi.nullable(),
  paraBirimi: z.string(),
  aciklama: z.string().nullable(),
  iptalNedeni: z.string().nullable(),
  // Bekletilen ve iptal edilen RFQ'nun durduğu aşama; bekletmede notla birlikte dolu.
  oncekiDurum: rfqDurumuSemasi.nullable(),
  beklemeNotu: z.string().nullable(),
  kalemSayisi: z.number().int(),
  // Bağlı teklif (dilim 4'te açılır); yoksa null.
  teklifId: z.number().int().nullable(),
  teklifNo: z.string().nullable(),
  olusturan: z.string().nullable(),
  olusturma: zamanSemasi,
  guncelleme: zamanSemasi.nullable(),
  // 5047: açan ve son düzenleyen; sunucu her zaman yazar, isteğe bağlı olması alandan önceki istemci örnekleri içindir.
  iz: kayitIziSemasi.optional(),
  surum: surumSemasi,
});

export const rfqAyrintiSemasi = rfqSemasi.extend({
  kalemler: z.array(rfqKalemiSemasi),
  degerlendirme: rfqDegerlendirmeSemasi.nullable(),
  karar: rfqKararSemasi.nullable(),
  // NO-GO geri alındıysa gerekçesi; yeni karar verilince boşalır (eski karar değişiklik defterindedir).
  yenidenGerekcesi: z.string().nullable(),
  // 3902: şablondan doldurulan formlar (son kayıt); doldurulmamışsa null.
  formlar: rfqFormlariSemasi,
});
export const rfqListesiCevabi = listeCevapSemasi(rfqSemasi);

// ---- Dilim 4b: RFQ belgeleri (KURGU 8). Dosya ve sürümleri Ortak Dosyalar'dadır; burada satışın etiketi ve teklif sürümünün izi ----
export const RFQ_BELGE_TURLERI = ['step', 'cizim', 'sartname', 'anlasma', 'diger'] as const;
export const rfqBelgeTuruSemasi = z.enum(RFQ_BELGE_TURLERI);
export type RfqBelgeTuru = z.output<typeof rfqBelgeTuruSemasi>;

export const rfqBelgeEtiketGovdesi = z.object({
  dosyaId: z.number().int().positive(),
  tur: rfqBelgeTuruSemasi,
  musteriRev: istege(20),
});

// Son teklif sürümüne göre: ayni (aynı sürüm), degisti (sonra yeni sürüm yüklendi), yeni (sürüm verilirken yoktu); teklif sürümü yoksa null.
export const RFQ_BELGE_DURUMLARI = ['ayni', 'degisti', 'yeni'] as const;
export type RfqBelgeDurumu = (typeof RFQ_BELGE_DURUMLARI)[number];

export const rfqBelgesiSemasi = z.object({
  dosyaId: z.number().int(),
  ad: z.string(),
  // RFQ klasörünün altındaki yol; klasörün kendisinde boş.
  altYol: z.array(z.string()),
  // Etiketsiz dosya "diger" görünür; etiketli false.
  tur: rfqBelgeTuruSemasi,
  etiketli: z.boolean(),
  musteriRev: z.string().nullable(),
  surumSirasi: z.number().int(),
  boyut: z.number(),
  yukleyen: z.string().nullable(),
  zaman: zamanSemasi,
  teklifteki: z.number().int().nullable(),
  durum: z.enum(RFQ_BELGE_DURUMLARI).nullable(),
});
// belgeler null: kişi RFQ klasörünü Ortak Dosyalar'da görmüyor (izin ya da klasör yok); görmediği alt klasör hiç dönmez.
export const rfqBelgeleriCevabi = z.object({
  belgeler: z.array(rfqBelgesiSemasi).nullable(),
  teklifNo: z.string().nullable(),
  teklifSurumNo: z.number().int().nullable(),
});

// 4001-7: RFQ'ya bağlı toplantılar (toplantı modülü kişinin görebildiğini verir); en yeni önce.
export const rfqToplantilariCevabi = z.object({
  toplantilar: z.array(z.object({ id: z.number().int(), baslik: z.string(), baslangic: zamanSemasi, durum: z.enum(TOPLANTI_DURUMLARI) })),
});

export const teklifBelgesiSemasi = z.object({
  dosyaId: z.number().int(),
  ad: z.string(),
  tur: rfqBelgeTuruSemasi,
  musteriRev: z.string().nullable(),
  dosyaSurumu: z.number().int(),
  guncelSurum: z.number().int(),
  degisti: z.boolean(),
});
// Teklif RFQ'ya bağlı değilse ya da kişi RFQ klasörünü görmüyorsa surumler null. Kişinin bugün görmediği belge listede yoktur.
export const teklifBelgeleriCevabi = z.object({
  rfqId: z.number().int().nullable(),
  surumler: z.array(z.object({ surumNo: z.number().int(), belgeler: z.array(teklifBelgesiSemasi) })).nullable(),
  // Son sürümden sonra RFQ klasörüne eklenen (kişinin gördüğü) dosya sayısı; son sürüm yoksa null.
  sonradanEklenen: z.number().int().nullable(),
});

export type RfqEkleGovdesi = z.input<typeof rfqEkleGovdesi>;
export type RfqEkleVerisi = z.output<typeof rfqEkleGovdesi>;
export type RfqGuncelleGovdesi = z.input<typeof rfqGuncelleGovdesi>;
export type RfqGuncelleVerisi = z.output<typeof rfqGuncelleGovdesi>;
export type RfqIptalVerisi = z.output<typeof rfqIptalGovdesi>;
export type RfqListesiSuzgeci = z.output<typeof rfqListesiSorgusu>;
export type RfqKalemi = z.output<typeof rfqKalemiSemasi>;
export type Rfq = z.output<typeof rfqSemasi>;
export type RfqAyrintisi = z.output<typeof rfqAyrintiSemasi>;
export type RfqDegerlendirmeGovdesi = z.input<typeof rfqDegerlendirmeGovdesi>;
export type RfqDegerlendirmeVerisi = z.output<typeof rfqDegerlendirmeGovdesi>;
export type RfqOnTeknikYazGovdesi = z.input<typeof rfqOnTeknikYazGovdesi>;
export type RfqOnTeknikYazVerisi = z.output<typeof rfqOnTeknikYazGovdesi>;
export type RfqDegerlendirmesi = z.output<typeof rfqDegerlendirmeSemasi>;
export type RfqKararVerisi = z.output<typeof rfqKararGovdesi>;
export type RfqKarari = z.output<typeof rfqKararSemasi>;
export type BaslikDurumu = z.output<typeof baslikDurumuSemasi>;
export type RfqListesiCevabi = z.output<typeof rfqListesiCevabi>;
export type RfqBelgeEtiketVerisi = z.output<typeof rfqBelgeEtiketGovdesi>;
export type RfqBelgeEtiketGovdesi = z.input<typeof rfqBelgeEtiketGovdesi>;
export type RfqBelgesi = z.output<typeof rfqBelgesiSemasi>;
export type RfqBelgeleriCevabi = z.output<typeof rfqBelgeleriCevabi>;
export type RfqToplantilariCevabi = z.output<typeof rfqToplantilariCevabi>;
export type TeklifBelgesi = z.output<typeof teklifBelgesiSemasi>;
export type TeklifBelgeleriCevabi = z.output<typeof teklifBelgeleriCevabi>;
