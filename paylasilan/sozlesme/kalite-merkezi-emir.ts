import { z } from 'zod';
import { listeCevapSemasi, sayfaSorguAlanlari } from '../liste.ts';
import { EMIR_DURUMLARI, IS_EMRI_DURUMLARI } from './uretim-emirleri.ts';
import { KM_NITEL_SONUCLAR, KM_OLCUM_KAYNAKLARI, kmAqlAyari, kmNumuneKurali } from './kalite-merkezi-studyo.ts';
import { zamanSemasi } from '../zaman.ts';

// Üretim emrinin kalite sayfası (5682): emrin her operasyonunda ne ölçülecek, kaç parçada ölçülecek, ne kadarı ölçüldü. Kontrol lotu, birlikte
// kabul ya da reddedilen parçalardır; malzeme lotu ve üretim lotu değildir.
const kimlik = z.coerce.number<number>().int().positive().max(2147483647);

// is: kalite işi olan açık emirler; plan: ölçüsü ya da numune planı eksik açık emirler; acik: bütün açık emirler; biten: bitmiş ve iptal.
export const KM_EMIR_SUZGECLERI = ['is', 'plan', 'acik', 'biten'] as const;
export const kmEmirKaliteSorgusu = z.object({
  ...sayfaSorguAlanlari,
  goster: z.enum(KM_EMIR_SUZGECLERI).prefault('is'),
  ara: z.string().trim().max(80).optional(),
});
export const kmEmirKaliteParametresi = z.object({ uretimEmriId: kimlik });
export const kmParcaOlcumleriParametresi = z.object({ uretimEmriId: kimlik, isEmriId: kimlik });
// yeniden: reddedilip ayıklanan lotun yeni turdaki ölçümleri.
export const kmParcaOlcumleriSorgusu = z.object({ sira: kimlik, parti: kimlik.optional(), yeniden: z.literal('1').optional() });

// uretim: parça sayılırken ölçülür; kalite: istasyonu kalite olan adım, kontrol lotu ve kararı onundur; fason: dönen parça girişte muayene
// edilir; muayene: emrin kendi dış kontrol adımı.
export const KM_ADIM_TURLERI = ['uretim', 'kalite', 'fason', 'muayene'] as const;
export const KM_ADIM_HALLERI = [
  'gkk', 'muayene', 'olcu-yok', 'plan-yok', 'durduruldu', 'ret', 'kabul', 'olculecek', 'karar', 'olculdu', 'suruyor', 'sirada',
] as const;
export const KM_KALITE_ISLERI = ['olcu-yok', 'plan-yok', 'durduruldu', 'olculecek', 'karar', 'ret', 'olculmedi', 'bitti', 'uretim'] as const;
export const kmKaliteIsi = z.object({ kod: z.enum(KM_KALITE_ISLERI), opNo: z.number().int().nullable(), adet: z.number().int().nullable() });

export const KM_LOT_HALLERI = ['adim-yok', 'gonderilmedi', 'verilmedi', 'kabul', 'ret'] as const;
export const kmEmirKaliteSatiri = z.object({
  id: z.number().int(), emirNo: z.string(), parcaNo: z.string().nullable(), parcaAdi: z.string().nullable(), adet: z.number().int(),
  termin: z.string().nullable(), durum: z.enum(EMIR_DURUMLARI),
  // Sayımı olan son adım; hiç sayılmamış emirde ilk adım. sayilan: sağlam ve hatalı; sayımı olmayan adımda boş.
  suAnki: z.object({ opNo: z.number().int(), ad: z.string(), sayilan: z.number().int().nullable() }).nullable(),
  olcu: z.number().int().nonnegative(),
  planli: z.number().int().nonnegative(), olculen: z.number().int().nonnegative(),
  olcum: z.object({ yapilan: z.number().int(), toplam: z.number().int(), sinirDisi: z.number().int() }),
  lot: z.object({ hal: z.enum(KM_LOT_HALLERI), kararli: z.number().int(), toplam: z.number().int() }),
  is: kmKaliteIsi,
});
export const kmEmirKaliteListesi = listeCevapSemasi(kmEmirKaliteSatiri).extend({
  sayilar: z.object({ is: z.number().int(), plan: z.number().int(), acik: z.number().int() }),
});

export const KM_NUMUNE_HALLERI = ['bos', 'eksik', 'tamam', 'bozuk'] as const;
// eksik: bu parçada henüz ölçülmemiş ölçü sayısı; sınır dışı parçanın da eksiği olabilir.
export const kmEmirNumunesi = z.object({ sira: z.number().int().positive(), kume: z.number().int().nonnegative(), hal: z.enum(KM_NUMUNE_HALLERI), eksik: z.number().int().nonnegative() });
export const KM_AQL_SINIFLARI = ['Kritik', 'Majör', 'Minör'] as const;
// n boş: sınıfın hiçbir ölçüsü lot kuralında seçilmedi, ölçülmesi istenmez. bulunan boş: istenmeyen sınıfta kusurlu parça da yazılmadı.
const lotSiniflari = z.array(z.object({ sinif: z.enum(KM_AQL_SINIFLARI), n: z.number().int().nullable(), ac: z.number().int(), bulunan: z.number().int().nullable() })).nullable();
export const kmEmirPartisi = z.object({
  // Adım makineler arasında bölünmediyse boş; bölündüyse terminaldeki partinin numarası.
  no: z.number().int().nullable(), adet: z.number().int(), sayilan: z.number().int().nullable(),
  // Parti kontrol lotuysa kaçıncı olduğu; numara lotlar yeniden bölününce değişir, ekranda bu yazılır.
  lot: z.object({ sira: z.number().int(), toplam: z.number().int() }).nullable(),
  // Kalite adımında sınıf başına numune ve izin verilen kusurlu parça; öteki adımlarda boş.
  siniflar: lotSiniflari,
  // Numunede ölçülecek balonlar; numuneler kümeye sırasıyla bakar (aynı küme yüzlerce parçada yinelenir).
  kumeler: z.array(z.array(z.number().int())), numuneler: z.array(kmEmirNumunesi),
  yapilan: z.number().int(), sinirDisi: z.number().int(), olculecek: z.number().int(),
  karar: z.object({ no: z.string(), sonuc: z.enum(['Kabul', 'Ret']), kisi: z.string().nullable(), tarih: z.string().nullable() }).nullable(),
  // Reddedilen lot ayıklanınca yeniden karara sunulan adet, planı ve yeni ölçümleri. onceki: ret kaydının numarası.
  yeniden: z.object({
    onceki: z.string(), adet: z.number().int(), siniflar: lotSiniflari, kumeler: z.array(z.array(z.number().int())), numuneler: z.array(kmEmirNumunesi),
    yapilan: z.number().int(), sinirDisi: z.number().int(), olculecek: z.number().int(),
  }).nullable(),
});
export const KM_PLAN_KAYNAKLARI = ['emir', 'parca', 'musteri', 'genel'] as const;
// Numune planı artık değişmez: ret lotu yeniden sunulmayı bekliyor, bütün lotlar karara bağlandı ya da operasyon bitti.
export const KM_PLAN_KILITLERI = ['ret', 'kararli', 'bitti'] as const;
export const kmEmirAdimi = z.object({
  isEmriId: z.number().int(), opNo: z.number().int(), ad: z.string(), istasyon: z.string().nullable(), tur: z.enum(KM_ADIM_TURLERI), durum: z.enum(IS_EMRI_DURUMLARI),
  sayilan: z.number().int().nullable(), adet: z.number().int(),
  // Bu operasyonda ölçülecek balonlar (kimlik); resim ve sınırlar parçanın planından okunur.
  balonlar: z.array(z.number().int()), kritik: z.number().int(),
  // Bu operasyona yazılı numune planı; yoksa boş. kaynak ve aql yalnız kalite adımında anlam taşır.
  // tabanGecti: parça sıkılaştırılmış muayenede ve emre özel lot kuralı daha gevşek ya da ölçü çıkarıyor; lotta emir olmasa geçecek sınır uygulanır, bütün ölçüler istenir.
  plan: z.object({
    kaynak: z.enum(KM_PLAN_KAYNAKLARI), kurallar: z.array(kmNumuneKurali), aql: kmAqlAyari.nullable(), siddet: z.string().nullable(), tabanGecti: z.boolean(),
  }).nullable(),
  planKilidi: z.enum(KM_PLAN_KILITLERI).nullable(),
  // Terminaldeki iş parçanın eski numune planıyla gönderilmiş; yenisini Hazırlık'ta güncellenince alır.
  terminalEski: z.boolean(),
  terminalde: z.boolean(),
  hal: z.enum(KM_ADIM_HALLERI), halAdedi: z.number().int().nullable(),
  // Sayaca girmeyenler: hangi parçada ölçüldüğü yazılmamış ölçümler ve eski resim revizyonuyla ölçülmüş parçalar.
  sirasiz: z.number().int(), eskiRevizyon: z.number().int(),
  // Bölünmüş adımda hangi partide sayıldığı bilinmeyen parça.
  partisiz: z.number().int(),
  partiler: z.array(kmEmirPartisi),
});
export const KM_EMIR_KILITLERI = ['kapandi', 'iptal', 'partilerde'] as const;
export const kmEmirKalitesi = z.object({
  id: z.number().int(), emirNo: z.string(), malzemeNo: z.number().int().nullable(), parcaNo: z.string().nullable(), parcaAdi: z.string().nullable(),
  adet: z.number().int(), termin: z.string().nullable(), durum: z.enum(EMIR_DURUMLARI),
  resimler: z.array(z.object({ id: z.number().int(), ad: z.string(), revizyon: z.string().nullable() })), olcu: z.number().int(),
  malzemeLotlari: z.array(z.string()),
  // Ölçüm yazılamıyorsa nedeni: kapanışı onaylı, iptal ya da partilere dağıtılmış (ölçüm partinin kendi emrindedir).
  kilit: z.enum(KM_EMIR_KILITLERI).nullable(),
  is: kmKaliteIsi, adimlar: z.array(kmEmirAdimi),
  // Bu emre özel planı yazılmış ama adımı emirden kalkmış operasyonlar: plan kullanılmıyor.
  bostaPlanlar: z.array(z.object({ opNo: z.number().int() })),
});
// Adımın emre özel numune planı ve düzenleyenin gördükleri. emir.kurallar boş: kişi parçanın planına dönmüş. parcaYeri: operasyonun parçanın
// yürürlükteki rotasındaki bugünkü yeri; yoksa plan parçaya yazılamaz. etkilenen: parçaya yazılırsa planı değişecek öteki açık emirler.
export const kmEmirPlani = z.object({
  emir: z.object({ kurallar: z.array(kmNumuneKurali).nullable(), surum: z.number().int().positive(), kisi: z.string().nullable(), zaman: zamanSemasi }).nullable(),
  parca: z.object({ kurallar: z.array(kmNumuneKurali), surum: z.number().int().positive() }).nullable(),
  parcaYeri: z.object({ opNo: z.number().int().positive(), operasyonId: z.number().int() }).nullable(),
  etkilenen: z.number().int().nonnegative(),
});
export const KM_PLAN_HEDEFLERI = ['emir', 'parca'] as const;
const surum = z.number().int().positive().max(2147483647).nullable();
// kurallar null: emre özel plan bırakılır, parçanın planı geçer.
export const kmEmirPlaniGovdesi = z.object({ hedef: z.enum(KM_PLAN_HEDEFLERI), kurallar: z.array(kmNumuneKurali).max(50).nullable(), emirSurumu: surum, parcaSurumu: surum })
  .refine((g) => g.hedef === 'emir' || g.kurallar !== null, 'Parçaya kural yazılır.');
// Art arda reddedilen lotlar yüzünden durdurulan parça sıkılaştırılmış muayeneyle yeniden başlar; anahtarı ve tarihi sunucu yazar.
export const kmLotYenidenBaslatGovdesi = z.object({ parcaNo: z.string().trim().min(1).max(200) });
export const kmLotYenidenBaslatCevabi = z.object({ siddet: z.string() });
// Tek parçanın ölçümleri, balon başına yeniden eskiye: ilki geçerli değer, kalanı düzeltilmiş eskileridir.
export const kmParcaOlcumu = z.object({
  id: z.number().int(), balonId: z.number().int(), deger: z.string().nullable(), nitel: z.enum(KM_NITEL_SONUCLAR).nullable(), uygun: z.boolean(),
  kaynak: z.enum(KM_OLCUM_KAYNAKLARI), kisi: z.string().nullable(), zaman: zamanSemasi,
});
export const kmParcaOlcumleriCevabi = z.object({ olcumler: z.array(kmParcaOlcumu) });

export type KmEmirSuzgeci = (typeof KM_EMIR_SUZGECLERI)[number];
export type KmEmirKaliteSorgusu = z.output<typeof kmEmirKaliteSorgusu>;
export type KmAdimTuru = (typeof KM_ADIM_TURLERI)[number];
export type KmAdimHali = (typeof KM_ADIM_HALLERI)[number];
export type KmKaliteIsi = z.output<typeof kmKaliteIsi>;
export type KmEmirKaliteSatiri = z.output<typeof kmEmirKaliteSatiri>;
export type KmEmirKaliteListesi = z.output<typeof kmEmirKaliteListesi>;
export type KmEmirNumunesi = z.output<typeof kmEmirNumunesi>;
export type KmEmirPartisi = z.output<typeof kmEmirPartisi>;
export type KmEmirAdimi = z.output<typeof kmEmirAdimi>;
export type KmEmirKalitesi = z.output<typeof kmEmirKalitesi>;
export type KmEmirKilidi = (typeof KM_EMIR_KILITLERI)[number];
export type KmPlanKilidi = (typeof KM_PLAN_KILITLERI)[number];
export type KmEmirPlani = z.output<typeof kmEmirPlani>;
export type KmEmirPlaniGovdesi = z.output<typeof kmEmirPlaniGovdesi>;
export type KmLotYenidenBaslatCevabi = z.output<typeof kmLotYenidenBaslatCevabi>;
export type KmParcaOlcumu = z.output<typeof kmParcaOlcumu>;
