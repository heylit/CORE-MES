import { z } from 'zod';
import { AZAMI_ON_ROTA_OPERASYONU } from './proses-on-rota-sabitleri.ts';
import { BENZER_DURUMLARI } from './proses-benzer.ts';

// Süre önerisi (4407, CAPP K3): ön rotanın iç operasyonlarına benzer parçaların ÖLÇÜLMÜŞ ayar ve birim süresi; talaştan tahmin yalnız
// parça toplamının kontrol satırıdır, operasyona yazılmaz (1195 c). Öneri kaydedilmez; uygulanan değer ön rotada istemci beyanıdır.

const tipKimligi = z.coerce.number<number>().int().positive().max(2147483647);
export const sureOnerileriSorgusu = z.object({
  malzemeNo: z.coerce.number<number>().int().positive().max(2147483647),
  // Ön rotadaki iç operasyonların tipleri, form sırasıyla (aynı tip birden çok kez gelebilir); dış operasyon gönderilmez.
  tip: z.union([tipKimligi, z.array(tipKimligi).max(AZAMI_ON_ROTA_OPERASYONU)]).optional(),
});

// Öneri yoksa nedeni: benzer parçalarda bu tipte adım yok, adım var ama ölçüm yok, rota görme yetkisi yok.
export const SURE_ONERISI_NEDENLERI = ['operasyon-yok', 'olcum-yok', 'yetki-yok'] as const;

const kunye = z.object({ id: z.number().int(), kod: z.string(), ad: z.string().nullable() });
const sureKaynagi = z.object({ malzeme: kunye, benzerlik: z.number().min(0).max(1), opNo: z.number().int(), olcumDk: z.number(), olcumAdedi: z.number().int() });
const sureDegeri = z.object({
  dk: z.number().positive(),
  // Dayandığı ölçüm adedi (eşleşen adımların ölçüm sayısı toplamı); azOlcum bu adet 3'ten azsa (2564 a ile aynı eşik).
  olcumAdedi: z.number().int(),
  azOlcum: z.boolean(),
  kaynaklar: z.array(sureKaynagi),
});

export const sureOnerisiSatiri = z.object({
  sira: z.number().int(),
  operasyonTipiId: z.number().int(),
  ayar: sureDegeri.nullable(),
  birim: sureDegeri.nullable(),
  neden: z.enum(SURE_ONERISI_NEDENLERI).nullable(),
});

export const sureOnerileriCevabi = z.object({
  benzer: z.enum(BENZER_DURUMLARI),
  adaySayisi: z.number().int(),
  satirlar: z.array(sureOnerisiSatiri),
  // Parçanın talaştan süre tahmini (geometri.oku ister; yoksa ya da hesaplanamadıysa null). Kalibresizse aralık geniştir.
  tahmin: z.object({
    altDk: z.number(), ortaDk: z.number(), ustDk: z.number(), kalibre: z.boolean(), n: z.number().int(), hataYuzde: z.number().nullable(),
  }).nullable(),
});

export type SureOnerileriCevabi = z.infer<typeof sureOnerileriCevabi>;
export type SureOnerisiSatiri = z.infer<typeof sureOnerisiSatiri>;
export type SureDegeri = z.infer<typeof sureDegeri>;
export type SureOnerisiNedeni = (typeof SURE_ONERISI_NEDENLERI)[number];
