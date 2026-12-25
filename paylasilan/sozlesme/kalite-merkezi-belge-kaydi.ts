import { z } from 'zod';
import { KM_NITEL_SONUCLAR } from './kalite-merkezi-studyo.ts';

// 4877 D4a: kalite belgesi kayıttan üretilir; çıkarıldığı andaki içeriği ve PDF'i saklanır, sonradan değişen kayıt eski belgeyi değiştirmez.
export const kmBelgeEmriParametresi = z.object({ uretimEmriId: z.coerce.number<number>().int().positive().max(2_147_483_647) });
export const kmCikanBelgeParametresi = z.object({ belgeId: z.coerce.number<number>().int().positive().max(2_147_483_647) });

export const kmRaporSatiri = z.object({
  balonId: z.number().int().positive(),
  no: z.number().int().positive(),
  resim: z.string(),
  revizyon: z.string().nullable(),
  nominal: z.string(),
  alt: z.string().nullable(),
  ust: z.string().nullable(),
  kritik: z.boolean(),
  // Ölçüldükten sonra resimden kaldırılan balon.
  kaldirildi: z.boolean(),
  // Geçerli son ölçüm; hiç ölçülmeyen ya da son ölçümü "yanlış yazım" diye düşürülen balonda boş.
  son: z.object({
    deger: z.string().nullable(), nitel: z.enum(KM_NITEL_SONUCLAR).nullable(), uygun: z.boolean(), kisi: z.string().nullable(), zaman: z.string(), alet: z.string().nullable(),
  }).nullable(),
  // Emirde sayılan bütün ölçümleri: kaç tane ve hangi aralıkta.
  adet: z.number().int().nonnegative(),
  enAz: z.string().nullable(),
  enCok: z.string().nullable(),
  // Son ölçümden önceki, sayılan ve bugünkü sınırın dışında kalan ölçümler; sonuç son ölçümdendir.
  oncekiDisi: z.number().int().nonnegative(),
});
export const kmOlcumRaporu = z.object({
  emirNo: z.string(), emirAdedi: z.number(), parcaNo: z.string(), parcaAd: z.string(),
  satirlar: z.array(kmRaporSatiri),
  olculmemis: z.number().int().nonnegative(),
  sinirDisi: z.number().int().nonnegative(),
  oncekiDisi: z.number().int().nonnegative(),
  yanlisYazim: z.number().int().nonnegative(),
});
export const kmCikanBelge = z.object({ id: z.number().int().positive(), no: z.string(), kisi: z.string().nullable(), zaman: z.string(), neden: z.string().nullable(), bekleyen: z.array(z.string()) });

// Belgeye giren emrin karar bekleyeni ya da açık uygunsuzluğu varken ne olacağı ayardan gelir.
export const KM_BELGE_KIPLERI = ['durdur', 'sor', 'gec'] as const;
export const kmOlcumRaporuCevabi = z.object({
  rapor: kmOlcumRaporu,
  bekleyen: z.array(z.string()),
  kip: z.enum(KM_BELGE_KIPLERI),
  // Ekranda görülen son ölçüm: arada ölçüm gelir ya da düşerse belge çıkarılmaz, rapor yeniden okunur.
  damga: z.string(),
  // Bu emirden ayrılmış ve geri birleşmemiş kollar: ölçümleri kendi raporlarına girer.
  ayriKollar: z.array(z.string()),
  // Emir bir kolsa ayrıldığı emir: bölünmeden önceki ölçümler onun raporundadır.
  ustEmir: z.string().nullable(),
  belgeler: z.array(kmCikanBelge),
});
export const kmBelgeCikarGovdesi = z.object({ damga: z.string().min(1).max(100), neden: z.string().trim().min(1).max(500).optional() });
export const kmBelgeCikarCevabi = z.object({ belge: kmCikanBelge });

// AS9102 ilk parça muayenesi. Ölçüler ilk parça onayının ölçümleridir; malzeme, özel proses ve lot emrin kayıtlarındandır, kişi yalnız neden ve kapsam seçer.
export const KM_FAI_KAPSAMLARI = ['tam', 'kismi'] as const;
export const KM_FAI_NEDENLERI = ['yeni-parca', 'tasarim', 'proses', 'tedarikci', 'takim', 'uzun-ara'] as const;
const faiBelgesi = z.object({ tur: z.string(), no: z.string(), gecerlilik: z.string().nullable(), parcadan: z.boolean() });
export const kmFaiIcerigi = z.object({
  rapor: kmOlcumRaporu,
  kurum: z.string(),
  musteri: z.string().nullable(),
  siparisNo: z.string().nullable(),
  lotlar: z.array(z.string()),
  malzemeler: z.array(z.object({
    kod: z.string(), ad: z.string(), lotNo: z.string().nullable(), partiNo: z.string().nullable(), dokumNo: z.string().nullable(), sertifikaNo: z.string().nullable(), belgeler: z.array(z.string()),
  })),
  lotsuzMalzeme: z.number().int().nonnegative(),
  ozelProsesler: z.array(z.object({ opNo: z.number().int(), ad: z.string(), firma: z.string().nullable(), siparisNo: z.string().nullable() })),
  // Parçaya ya da emre elle bağlanmış sertifika ve test raporları.
  belgeler: z.array(faiBelgesi),
  ncrler: z.array(z.string()),
  // Basılacak formlarda boş kalan yerler; belge çıkınca kayıtta kalır.
  eksikler: z.array(z.string()),
});
export const kmFaiCevabi = z.object({
  icerik: kmFaiIcerigi, bekleyen: z.array(z.string()), kip: z.enum(KM_BELGE_KIPLERI), damga: z.string(), belgeler: z.array(kmCikanBelge),
});
// Seçilen neden esas onayı belirler (değişiklikte son onay); seçilmeden ilk onay okunur.
export const kmFaiSorgusu = z.object({ faiNedeni: z.enum(KM_FAI_NEDENLERI).optional() });
export const kmFaiCikarGovdesi = kmBelgeCikarGovdesi.extend({ faiNedeni: z.enum(KM_FAI_NEDENLERI), kapsam: z.enum(KM_FAI_KAPSAMLARI) });

// Uygunluk belgesi emrin bir sevkine çıkar; adet, irsaliye ve müşteri sevkin kaydındandır.
const uygunlukSevki = z.object({
  kalemId: z.number().int().positive(), tarih: z.string(), adet: z.string().nullable(), musteri: z.string().nullable(), siparisNo: z.string().nullable(), irsaliyeNo: z.string().nullable(),
});
export const kmUygunlukIcerigi = z.object({
  emirNo: z.string(), parcaNo: z.string(), parcaAd: z.string(), revizyon: z.string().nullable(), kurum: z.string(), lotlar: z.array(z.string()),
  sevkler: z.array(uygunlukSevki),
  // Sapmayla kabul edilmiş numuneler ve olduğu gibi ya da tamirle bırakılmış uygunsuzluklar.
  sapmalar: z.array(z.string()),
  // Emrin çıkmış son ölçüm raporu ve FAI'si.
  raporlar: z.array(z.string()),
  eksikler: z.array(z.string()),
});
export const kmUygunlukCevabi = z.object({
  icerik: kmUygunlukIcerigi, bekleyen: z.array(z.string()), kip: z.enum(KM_BELGE_KIPLERI), damga: z.string(),
  // sevk: belgenin çıktığı sevk, belgede basıldığı hâliyle.
  belgeler: z.array(kmCikanBelge.extend({ sevk: uygunlukSevki.nullable() })),
});
export const kmUygunlukCikarGovdesi = kmBelgeCikarGovdesi.extend({ kalemId: z.number().int().positive(), beyan: z.literal(true) });

export type KmUygunlukSevki = z.output<typeof uygunlukSevki>;
export type KmUygunlukIcerigi = z.output<typeof kmUygunlukIcerigi>;
export type KmUygunlukCevabi = z.output<typeof kmUygunlukCevabi>;
export type KmFaiIcerigi = z.output<typeof kmFaiIcerigi>;
export type KmFaiCevabi = z.output<typeof kmFaiCevabi>;
export type KmFaiCikarGovdesi = z.input<typeof kmFaiCikarGovdesi>;
export type KmFaiSecimi = Pick<z.output<typeof kmFaiCikarGovdesi>, 'faiNedeni' | 'kapsam'>;
export type KmRaporSatiri = z.output<typeof kmRaporSatiri>;
export type KmOlcumRaporu = z.output<typeof kmOlcumRaporu>;
export type KmCikanBelge = z.output<typeof kmCikanBelge>;
export type KmBelgeKipi = (typeof KM_BELGE_KIPLERI)[number];
export type KmOlcumRaporuCevabi = z.output<typeof kmOlcumRaporuCevabi>;
export type KmBelgeCikarGovdesi = z.input<typeof kmBelgeCikarGovdesi>;
export type KmBelgeCikarCevabi = z.output<typeof kmBelgeCikarCevabi>;
