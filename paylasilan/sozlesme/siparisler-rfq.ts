import { z } from 'zod';
import { secilenFirmaKodu } from './ayarlar.ts';
import { listeCevapSemasi, listeSorguAlanlari } from '../liste.ts';
import { ondalikMetinSemasi } from '../ondalik.ts';
import { beklenenSurum, surumSemasi } from '../surum.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';
import { SATIR_EN_COK, miktarSemasi, paraBirimiSemasi } from './siparisler.ts';

// ---- Satış RFQ (3829): müşterinin teklif isteği; ön teknik değerlendirme ve GO/NO-GO'dan sonra teklife döner ----
// Satın almadaki "teklif isteği" (tedarikçiye) ayrı kavramdır; ekranda hep "Satış RFQ" yazılır.

// Durumlar kurgudadır (3829 KURGU 2); dilim 2a'da yalnız taslak ve iptal yazılır, öbürleri dilim 3-4'te açılır.
export const RFQ_DURUMLARI = ['taslak', 'degerlendirmede', 'karar-bekliyor', 'go', 'teklife-dondu', 'no-go', 'beklemede', 'iptal'] as const;
export const rfqDurumuSemasi = z.enum(RFQ_DURUMLARI);
export type RfqDurumu = z.output<typeof rfqDurumuSemasi>;

const istege = (azami: number) =>
  z.string().trim().max(azami, `En çok ${azami} karakter.`).nullish().transform((m) => (m ? m : null));

export const rfqKalemiGovdesi = z.object({
  malzemeNo: z.number().int().positive().nullish().transform((m) => m ?? null),
  tanim: z.string().trim().min(1, 'Kalem tanımı zorunlu.').max(200, 'En çok 200 karakter.'),
  miktar: miktarSemasi,
  birim: z.string().trim().max(40, 'En çok 40 karakter.').nullish().transform((b) => (b ? b : null)),
});

const rfqAlanlari = {
  firmaId: z.number().int().positive(),
  // Kendi firma kodumuz (3399 a gibi): yalnız açılışta okunur, numara bu kodla verilir.
  firmaKodu: secilenFirmaKodu.optional(),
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
  ...listeSorguAlanlari(['no', 'olusturma']),
  ara: z.string().trim().max(80).optional(),
  durum: rfqDurumuSemasi.optional(),
});

export const rfqKalemiSemasi = z.object({
  id: z.number().int(),
  sira: z.number().int(),
  malzemeNo: z.number().int().nullable(),
  malzemeKodu: z.string().nullable(),
  tanim: z.string(),
  birim: z.string().nullable(),
  miktar: ondalikMetinSemasi,
});

export const rfqSemasi = z.object({
  id: z.number().int(),
  no: z.string(),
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
  kalemSayisi: z.number().int(),
  // Bağlı teklif (dilim 4'te açılır); yoksa null.
  teklifId: z.number().int().nullable(),
  teklifNo: z.string().nullable(),
  olusturan: z.string().nullable(),
  olusturma: zamanSemasi,
  guncelleme: zamanSemasi.nullable(),
  surum: surumSemasi,
});

export const rfqAyrintiSemasi = rfqSemasi.extend({ kalemler: z.array(rfqKalemiSemasi) });
export const rfqListesiCevabi = listeCevapSemasi(rfqSemasi);

export type RfqEkleGovdesi = z.input<typeof rfqEkleGovdesi>;
export type RfqEkleVerisi = z.output<typeof rfqEkleGovdesi>;
export type RfqGuncelleGovdesi = z.input<typeof rfqGuncelleGovdesi>;
export type RfqGuncelleVerisi = z.output<typeof rfqGuncelleGovdesi>;
export type RfqIptalVerisi = z.output<typeof rfqIptalGovdesi>;
export type RfqListesiSuzgeci = z.output<typeof rfqListesiSorgusu>;
export type RfqKalemi = z.output<typeof rfqKalemiSemasi>;
export type Rfq = z.output<typeof rfqSemasi>;
export type RfqAyrintisi = z.output<typeof rfqAyrintiSemasi>;
export type RfqListesiCevabi = z.output<typeof rfqListesiCevabi>;
