import { z } from 'zod';
import { EMIR_TURLERI } from './emir-turleri.ts';
import { tarihSemasi } from '../zaman.ts';

// 3272: sipariş onayında açılacak (ya da açılmış) proje ve emirler. Sahibi Üretim Emirleri; onay penceresi ve siparişin
// "Proje ve emirler" kartı aynı cevabı okur. Fiyat taşınmaz.
const KIMLIK = z.number().int().positive();
const EMIR_DURUMLARI = ['taslak', 'planli', 'basladi', 'bitti', 'iptal'] as const;

// Emri açılmayacak kalem partisinin nedeni: malzeme üretilmiyor (ticari mal, hammadde), adet tam sayı değil ya da emri olmayan "Rework" partisi.
export const SIPARIS_ACILISI_ATLAMALARI = ['uretilmez', 'tam-sayi-degil', 'stoktan', 'satin-alinir', 'rework'] as const;

// 3272-2 (Atölye şartı, KURGU 9): dokunulmamış emirde malzeme talebi ya da tamamlanmış hazırlık maddesi varsa onay geri alma ve iptal
// kilitlemez ama uyarır (satın alma siparişi ve stok fişi kilitler).
export const SIPARIS_ACILISI_UYARILARI = ['talep', 'hazirlik'] as const;

// 5819: kapanan siparişte taslak kalan emrin nedeni. ayri: siparişin onayıyla kendiliğinden açılmamış emir.
export const KAPANISTA_KALMA_NEDENLERI = ['ayri', 'parti', 'tedarik', 'malzeme', 'istasyon'] as const;

export const siparisAcilisiParametresi = z.object({ siparisId: z.coerce.number<number>().int().positive().max(2147483647) });

// 5666: kişinin alt parça seçimi; gönderilmeyen parçada varsayılan (stok yetiyorsa stoktan, yetmiyorsa bu emirde) açılışta hesaplanır.
export const altParcaSecimleriSemasi = z.array(z.object({
  kalemId: KIMLIK.max(2147483647), partiId: KIMLIK.max(2147483647).nullable(), malzemeNo: KIMLIK.max(2147483647), secim: z.enum(['uret', 'stok']),
})).max(2000);
// Emrin ağacındaki yer (paylasilan/alt-parca-karari.ts AltParcaDugumu); pencere kararı bu düğümlerle aynı kuralla hesaplar.
export const altParcaDugumuSemasi = z.object({
  dugum: z.string().nullable(), ustDugum: z.string(), katman: z.number().int(), malzemeNo: KIMLIK, oran: z.number(), engel: z.string().nullable(),
});

export const siparisAcilisiSatiri = z.object({
  kalemId: KIMLIK,
  kalemSira: z.number().int(),
  partiId: KIMLIK.nullable(),
  malzemeNo: KIMLIK,
  malzemeKodu: z.string().nullable(),
  malzemeAdi: z.string().nullable(),
  emirTuru: z.enum(EMIR_TURLERI),
  // Tam sayı değilse null (atlama "tam-sayi-degil").
  adet: z.number().int().nullable(),
  teslim: tarihSemasi.nullable(),
  // Emrin türüne düşen rota ve yürürlükteki revizyonu; rota ya da yürürlükte revizyon yoksa null ("Rota bekliyor"). 3296-3 a: elle true
  // ise partide seçilen rota; seçilen rota kullanılamadıysa (yürürlükte değil) türün rotası gelir ve elleDustu true olur.
  // seriyeDustu (3411 a): emrin türünün yürürlükte rotası yok; emir Seri rotasıyla açılır.
  rota: z.object({ ad: z.string(), harf: z.string(), elle: z.boolean().optional(), elleDustu: z.boolean().optional(), seriyeDustu: z.boolean().optional() }).nullable(),
  // altParca (5666): emrin içinde üretilen ve stoktan beklenen rotalı alt parça sayısı; alt parçası yoksa alan gelmez.
  emir: z.object({
    id: KIMLIK, no: z.string(), durum: z.enum(EMIR_DURUMLARI), rotaBekliyor: z.boolean(), altParca: z.object({ uretilen: z.number().int(), stoktan: z.number().int() }).optional(),
  }).nullable(),
  atlama: z.enum(SIPARIS_ACILISI_ATLAMALARI).nullable(),
  // 4323 a: partisiz kalemin teslim takvimi; iki ya da daha çok satırda emir onayda satır kadar partiye dağıtılır (adet ve termin satırdan).
  takvim: z.array(z.object({ id: KIMLIK, adet: z.string(), termin: tarihSemasi })).optional(),
  // 4323 a: emir açılmış ama takvim partilerine dağıtılamamış (rota bekliyor, tam sayı olmayan adet ya da dağıtım reddi): neden ve yol.
  dagitimUyarisi: z.string().nullable().optional(),
  // 5666: açılacak emrin alt parçaları; alt parçası yoksa ve emir açılmışsa boş. ileti: ağaç açılamadı, emir tek katmanlı açılır.
  altParcalar: z.object({ ileti: z.string().nullable(), dugumler: z.array(altParcaDugumuSemasi) }).optional(),
});

export const siparisAcilisiCevabi = z.object({
  // "Sipariş onayında proje ve emir aç" ayarı.
  acik: z.boolean(),
  // Var olan proje (id dolu) ya da açılacak projenin önerilen numarası ve adı.
  proje: z.object({ id: KIMLIK.nullable(), kod: z.string(), ad: z.string(), bitis: tarihSemasi.nullable() }),
  // 4020 c: proje henüz yoksa siparişin eklenebileceği var olan projeler (aynı firmanın aktif projeleri); proje varsa boş.
  adayProjeler: z.array(z.object({ id: KIMLIK, kod: z.string(), ad: z.string() })),
  satirlar: z.array(siparisAcilisiSatiri),
  // 5666: satırlardaki alt parçaların kartı ve yeni işe kalan stoğu. bekleyen: öteki işlerin ve siparişlerin beklediği, serbestten düşülmüş miktar.
  altParcaStogu: z.array(z.object({ malzemeNo: KIMLIK, kod: z.string(), ad: z.string().nullable(), serbest: z.number(), bekleyen: z.number() })).optional(),
  // Okuyan kişide onayla birlikte açmak için eksik olan işlemler (3272-1 b: eksikse onay reddedilir).
  eksikIslemler: z.array(z.string()),
  // Onay geri alınınca kalemden çözülecek, iptalde iptal olacak emirlerden talebi ya da tamamlanmış hazırlığı olanlar.
  geriAlmaUyarilari: z.array(z.object({ emirId: KIMLIK, emirNo: z.string(), nedenler: z.array(z.enum(SIPARIS_ACILISI_UYARILARI)).min(1) })),
  // 5819: onaylı sipariş kapatılınca iptal olacak ve açık kalacak emirler; neden yalnız taslak kalanda dolu.
  kapanis: z.object({
    iptalOlacak: z.array(z.object({ emirId: KIMLIK, emirNo: z.string(), malzemeAdi: z.string().nullable(), nedenler: z.array(z.enum(SIPARIS_ACILISI_UYARILARI)) })),
    acikKalacak: z.array(z.object({
      emirId: KIMLIK, emirNo: z.string(), malzemeAdi: z.string().nullable(), durum: z.enum(EMIR_DURUMLARI), neden: z.enum(KAPANISTA_KALMA_NEDENLERI).nullable(),
    })),
  }).optional(),
});

export const siparisAcilisiGovdesi = z.object({
  projeKodu: z.string().trim().min(1).max(24).optional(), projeId: KIMLIK.max(2147483647).optional(),
  altParcaSecimleri: altParcaSecimleriSemasi.optional(),
});
// uyarilar onayı ve açılışı durdurmaz: takvim partilerine dağıtılamayan (4323 a), adedi aşan (4370) ve "Rework" partisi emirsiz kalan kalem.
export const siparisAcilisiSonucu = z.object({
  projeId: KIMLIK.nullable(), acilan: z.number().int(), baglanan: z.number().int(), uyarilar: z.array(z.string()).optional(),
});

// 5666 (D10): siparişten alt parçasız açılmış taslak emir. durum null: eksik alt parça yok. eksik: stoku yetmeyen, bu emirde olmayan alt parça sayısı.
// engel: emirde kayıt olduğu ya da alt parça emre giremediği için eklenemez, nedeni. satir ve altParcaStogu onay penceresindeki seçimin aynısıdır.
export const altParcaEkleDurumuCevabi = z.object({
  durum: z.object({
    eksik: z.number().int(), engel: z.string().nullable(), surum: z.number().int(), revizyon: z.object({ id: KIMLIK, ad: z.string(), harf: z.string() }),
    satir: siparisAcilisiSatiri, altParcaStogu: siparisAcilisiCevabi.shape.altParcaStogu.unwrap(),
  }).nullable(),
});
export const altParcaEkleGovdesi = z.object({ surum: z.number().int(), secimler: z.array(altParcaSecimleriSemasi.element.pick({ malzemeNo: true, secim: true })).max(500) });
export const altParcaEkleCevabi = z.object({ uyarilar: z.array(z.string()), kaynakRevizyon: z.object({ id: KIMLIK, harf: z.string() }) });
export type AltParcaEkleDurumuCevabi = z.output<typeof altParcaEkleDurumuCevabi>;
export type AltParcaEkleDurumu = NonNullable<AltParcaEkleDurumuCevabi['durum']>;
export type AltParcaEkleGovdesi = z.output<typeof altParcaEkleGovdesi>;
export type AltParcaEkleCevabi = z.output<typeof altParcaEkleCevabi>;

export type SiparisAcilisiCevabi = z.output<typeof siparisAcilisiCevabi>;
export type SiparisAcilisiSatiri = z.output<typeof siparisAcilisiSatiri>;
export type SiparisAcilisiGovdesi = z.input<typeof siparisAcilisiGovdesi>;
export type SiparisAcilisiSonucu = z.output<typeof siparisAcilisiSonucu>;
export type KapanistaKalmaNedeni = (typeof KAPANISTA_KALMA_NEDENLERI)[number];
export type SiparisAcilisiUyarisi = (typeof SIPARIS_ACILISI_UYARILARI)[number];
export type SiparisAcilisiAtlamasi = (typeof SIPARIS_ACILISI_ATLAMALARI)[number];
