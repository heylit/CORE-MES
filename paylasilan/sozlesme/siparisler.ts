import { z } from 'zod';
import { kayitIziSemasi, kayitOnaylariSemasi } from '../kayit-izi.ts';
import { secilenFirmaKodu } from './ayarlar.ts';
import { listeCevapSemasi, listeSorguAlanlari } from '../liste.ts';
import { ondalikMetinSemasi } from '../ondalik.ts';
import { beklenenSurum, surumSemasi } from '../surum.ts';
import { TEKLIF_GEREKCESI_EN_COK } from '../teklif-uyarisi.ts';
import { TOPLU_EN_COK_SATIR } from '../toplu.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';
import { altParcaSecimleriSemasi } from './siparis-acilisi.ts';
import { PARA_BIRIMLERI } from './satin-alma.ts';
import { ELLE_SECILEN_TURLER, EMIR_TURLERI } from './emir-turleri.ts';

// Satış siparişi (soru 144 a, karar 56): sipariş başlığı ve satırları ilişkisel tutulur; üretim emri ve sevk satırı sipariş satırına bağlanır.

export const SIPARIS_DURUMLARI = ['taslak', 'onayli', 'kapandi', 'iptal'] as const;
export const siparisDurumuSemasi = z.enum(SIPARIS_DURUMLARI);

export const SATIR_EN_COK = 200;

// Miktar ve para metin taşınır (numeric): kayan nokta yuvarlaması saklanmaz.
const MIKTAR = /^\d{1,11}(\.\d{1,3})?$/;
const FIYAT = /^\d{1,13}(\.\d{1,4})?$/;
const ORAN = /^\d{1,3}(\.\d{1,2})?$/;
export const miktarSemasi = z.string().trim().regex(MIKTAR, 'Miktar en çok üç ondalıklı bir sayı olmalı (örnek: 12.5).')
  .refine((v) => /[1-9]/.test(v), 'Miktar sıfırdan büyük olmalı.');
export const birimFiyatSemasi = z.string().trim().regex(FIYAT, 'Birim fiyat en çok dört ondalıklı bir sayı olmalı (örnek: 12.50).');
export const kdvOraniSemasi = z.string().trim().regex(ORAN, 'KDV oranı en çok iki ondalıklı bir sayı olmalı (örnek: 20).')
  .refine((v) => Number(v) <= 100, 'KDV oranı 0 ile 100 arasındadır.');
// Gecikme cezası günlük yüzde (üç ondalık), tavan tutarın yüzdesi; boş "bilinmiyor" demektir, plan taban bedel kullanır (177-179 a).
const CEZA = /^\d{1,3}(\.\d{1,3})?$/;
export const cezaOraniSemasi = z.string().trim().regex(CEZA, 'Ceza oranı en çok üç ondalıklı bir yüzde olmalı (örnek: 0.5).')
  .refine((v) => Number(v) <= 100, 'Ceza oranı 0 ile 100 arasındadır.');
export const cezaTavaniSemasi = z.string().trim().regex(ORAN, 'Ceza tavanı en çok iki ondalıklı bir yüzde olmalı (örnek: 10).')
  .refine((v) => Number(v) <= 100, 'Ceza tavanı 0 ile 100 arasındadır.');
// 205 a: plan finansman bedeli için; boşsa plan sabit oranı kullanır.
export const odemeVadesiSemasi = z.number().int('Ödeme vadesi tam gün olmalı.').min(0, 'Ödeme vadesi 0 ile 365 gün arasındadır.').max(365, 'Ödeme vadesi 0 ile 365 gün arasındadır.');
// SIP-4 a: para birimi kur tutulan listeden seçilir (satın almayla aynı liste); serbest kod raporda çevrilemezdi.
export const PARA_BIRIMI_LISTEDE_YOK = `Para birimi şunlardan biri olmalı: ${PARA_BIRIMLERI.join(', ')}.`;
export const paraBirimiSemasi = z.string().trim().toUpperCase().pipe(z.enum(PARA_BIRIMLERI, { error: PARA_BIRIMI_LISTEDE_YOK }));

// Boş ya da yalnız boşluk "yok" demektir; boş dizgi saklanmaz.
const istege = (azami: number) =>
  z.string().max(azami, `En çok ${azami} karakter.`).nullish().transform((m) => {
    const kirpik = m?.trim();
    return kirpik ? kirpik : null;
  });

// 3244 b: kalem üretim çeşidine göre partilere ayrılır (örnek 10 FAI + 90 seri). Boş liste "tek seri parti" demektir (eski kalemler
// de öyle okunur). Tür emir türü listesidir (uretim-emirleri sahibi); toplam kalem miktarıdır (SIP-30). 3296-3 a: aynı türden birden
// çok parti olabilir; rotaId partide elle seçilen rotadır (boşsa çeşidin rotası; ürün ve yürürlük onayda rota sahibince denetlenir).
export const PARTI_EN_COK = 8;
export const partiGovdesi = z.object({ emirTuru: z.enum(ELLE_SECILEN_TURLER), adet: miktarSemasi, rotaId: z.number().int().positive().max(2147483647).nullish().transform((r) => r ?? null) });
export const partiListesiSemasi = z.array(partiGovdesi).max(PARTI_EN_COK, `Kalemde en çok ${PARTI_EN_COK} parti olabilir.`);

// 4323 a: kalem farklı günlerde teslim edilebilir (teslim takvimi: adet + termin, kartın biriminde). Boş ya da verilmemiş liste tek
// termin demektir (eski kalemler de öyle okunur). id kayıtlı satırdır (cevaptaki id): emre bağlı kalemde satır kimlikle yerinde yazılır,
// böylece araya ekleme ya da silme emrin bağını başka satıra kaydırmaz; id'siz satır yenidir. Takvim verilmezse dokunulmaz.
export const TAKVIM_EN_COK = 50;
export const teslimTakvimiSatiri = z.object({ id: z.number().int().positive().max(2147483647).optional(), adet: miktarSemasi, termin: tarihSemasi });
export const teslimTakvimiSemasi = z.array(teslimTakvimiSatiri).max(TAKVIM_EN_COK, `Kalemde en çok ${TAKVIM_EN_COK} teslim satırı olabilir.`)
  .refine((l) => { const idler = l.flatMap((t) => (t.id === undefined ? [] : [t.id])); return new Set(idler).size === idler.length; }, 'Aynı teslim satırı iki kez yazılamaz.');

// 3429-3 F (kart 3429 a): kalem nasıl karşılanır. Onayda yalnız "uret" kalemi emir açar; "stok" depodan ayrılır, "satin-al" satın
// alınır. Verilmezse "uret" (bugünkü davranış).
export const KARSILAMA_YOLLARI = ['uret', 'stok', 'satin-al'] as const;
export type KarsilamaYolu = (typeof KARSILAMA_YOLLARI)[number];

export const siparisSatiriGovdesi = z.object({
  // SIP-19 (3254 a): var olan kalemin kimliği; onayı geri alınmış siparişte emre bağlı kalem bununla eşlenir. Yeni kalemde yok.
  id: z.number().int().positive().max(2147483647).optional(),
  malzemeNo: z.number().int().positive(),
  miktar: miktarSemasi,
  // 201 a: fiyatı yalnız `siparisler.fiyat-oku` olan girer; öteki yazar kalemi fiyatsız (null) gönderir.
  birimFiyat: birimFiyatSemasi.nullish().transform((f) => f ?? null),
  // Boşsa siparişin termini geçerlidir.
  termin: tarihSemasi.nullish().transform((t) => t ?? null),
  aciklama: istege(500),
  // 3438 a: kart ailesinin yürürlükteki revizyonu değilse yeni kalemde zorunlu (sunucu denetler); yürürlükteki kartta yok sayılır.
  eskiRevizyonGerekcesi: istege(300).optional(),
  partiler: partiListesiSemasi.optional(),
  teslimTakvimi: teslimTakvimiSemasi.optional(),
  karsilama: z.enum(KARSILAMA_YOLLARI).optional(),
  // 3996 a: tanımlı sipariş birimi seçildiyse miktar ve birim fiyat o birimdedir; sunucu kartın birimine çevirir (partiler kartın
  // birimindedir). Boşsa miktar ve fiyat kartın birimindedir (bugünkü davranış).
  siparisBirimiId: z.number().int().positive().max(2147483647).nullable().optional(),
  // 4612 a: kalemin projesi; boşsa siparişin projesi. ayriProje kaleme ayrı yeni müşteri projesi açar. Emre bağlı kalemde değişmez.
  projeId: z.number().int().positive().max(2147483647).nullable().optional(),
  ayriProje: z.boolean().optional(),
});

const satirListesi = <T extends z.ZodType>(satir: T) =>
  z.array(satir).min(1, 'Siparişte en az bir satır olmalı.').max(SATIR_EN_COK, `Siparişte en çok ${SATIR_EN_COK} satır olabilir.`);
const siparisAlanlari = {
  firmaId: z.number().int().positive(),
  // 3399 a: kendi firma kodumuz; yalnız açılışta okunur (boşsa varsayılan), numara bu kodla verilir, sonra değişmez.
  firmaKodu: secilenFirmaKodu.optional(),
  musteriSiparisNo: istege(40),
  siparisTarihi: tarihSemasi,
  termin: tarihSemasi,
  paraBirimi: paraBirimiSemasi.prefault('TRY'),
  kdvOrani: kdvOraniSemasi,
  odemeKosulu: istege(200),
  aciklama: istege(1000),
  cezaOraniGun: cezaOraniSemasi.nullish().transform((v) => v ?? null),
  cezaTavaniOrani: cezaTavaniSemasi.nullish().transform((v) => v ?? null),
  odemeVadesiGun: odemeVadesiSemasi.nullish().transform((v) => v ?? null),
  // 4612 a: siparişin projesi; seçilmezse müşteri projesi kendiliğinden açılır (tekliften dönüşte teklifin projesi sürer).
  projeId: z.number().int().positive().max(2147483647).nullable().optional(),
  projeAdi: istege(200).optional(),
  satirlar: satirListesi(siparisSatiriGovdesi),
};

// SIP-07: termin sipariş tarihinden önce olamaz (başlık ve satır; veritabanında başlık kısıtı da var).
type Tarihli = { siparisTarihi: string; termin: string | null; satirlar: { termin: string | null }[] };
const tarihSirasi = (g: Tarihli) => (g.termin === null || g.termin >= g.siparisTarihi) && g.satirlar.every((s) => s.termin === null || s.termin >= g.siparisTarihi);
const TARIH_SIRASI = { message: 'Termin sipariş tarihinden önce olamaz.', path: ['termin'] };

export const idParametresi = z.object({ id: z.coerce.number<number>().int().positive().max(2147483647) });

export const siparisEkleGovdesi = z.object(siparisAlanlari).refine(tarihSirasi, TARIH_SIRASI);
// 4763: Logo'da teslim tarihi olmayan sipariş terminsiz açılır; uçların gövdesinde termin zorunludur.
export const logodanSiparisGovdesi = z.object({ ...siparisAlanlari, termin: tarihSemasi.nullable() }).refine(tarihSirasi, TARIH_SIRASI);
// Güncelleme tam kayıttır: satırlar bütün olarak yeniden yazılır (SIP-03: yalnız taslak).
export const siparisGuncelleGovdesi = z.object({ ...siparisAlanlari, ...beklenenSurum }).refine(tarihSirasi, TARIH_SIRASI);
// SIP-40 (3427-4 a): onaylı siparişte "Düzenle" yeni sürüm açar; gövde tam kayıttır, gerekçe zorunludur. Değişmeyecek alanlar
// (müşteri, para birimi, sipariş tarihi, kalem, malzeme) sunucuda denetlenir.
export const REVIZYON_GEREKCESI_EN_AZ = 3;
const revizyonMiktari = z.string().trim().regex(MIKTAR, 'Miktar en çok üç ondalıklı bir sayı olmalı (örnek: 12.5).')
  .refine((v) => /[1-9]/.test(v), 'Adet 0 olamaz; siparişin tamamı istenmiyorsa siparişi iptal edin.');
export const siparisRevizyonGovdesi = z.object({
  ...siparisAlanlari, ...beklenenSurum,
  satirlar: satirListesi(siparisSatiriGovdesi.extend({ miktar: revizyonMiktari })),
  // 4895: adet değişince sunucu yazmadan önce etkiyi döner (ONAY_GEREKLI, adetEtkisi); kişi onaylayınca aynı istek etkinin özetiyle gelir.
  adetOnayi: z.string().regex(/^[0-9a-f]{64}$/).optional(),
  gerekce: z.string().trim().min(REVIZYON_GEREKCESI_EN_AZ, 'Değişiklik gerekçesi zorunlu (en az 3 harf).').max(500, 'En çok 500 karakter.'),
}).refine(tarihSirasi, TARIH_SIRASI);
export const durumGovdesi = z.object({ ...beklenenSurum });
// SIP-41 (3429-1 a): sevk ya da fatura eksikken kapatma gerekçe ister; gerekçe uç denetim kaydına gövdeyle düşer.
// 5819: kapatan "Taslak emirleri de iptal et" kutusunu işaretli bıraktıysa true. Alan yoksa sorulmamıştır, emir iptal olmaz.
export const kapatGovdesi = z.object({ ...beklenenSurum, neden: z.string().trim().max(500, 'En çok 500 karakter.').optional(), emirleriIptalEt: z.boolean().optional() }).strict();
// 3272: onayda kendiliğinden açılan projenin numarası; verilmezse sipariş numarasından türetilir. Biçimi Projeler denetler (PRJ-01).
// 4020 c: projeId verilirse yeni proje açılmaz, sipariş o projeye eklenir (aynı firma, aktif proje).
export const onayGovdesi = z.object({
  ...beklenenSurum, projeKodu: z.string().trim().min(1).max(24).optional(), projeId: z.number().int().positive().max(2147483647).optional(),
  altParcaSecimleri: altParcaSecimleriSemasi.optional(),
});
// SIP-19 (3254 a): onay gerekçeyle geri alınır; gerekçe uç denetim kaydına gövdeyle düşer.
export const onayGeriAlGovdesi = z.object({
  ...beklenenSurum,
  neden: z.string().trim().min(1, 'Onayı geri alma nedeni zorunlu.').max(500, 'En çok 500 karakter.'),
}).strict();
// 3425 a: arşive kaldırma ve arşivden çıkarma yalnız sürümle gelir; neden sorulmaz (iptal nedeni yazılıdır).
export const siparisArsivGovdesi = z.object({ ...beklenenSurum });
export const iptalGovdesi = z.object({
  ...beklenenSurum,
  neden: z.string().trim().min(1, 'İptal nedeni zorunlu.').max(500, 'En çok 500 karakter.'),
});

export const siparisListesiSorgusu = z.object({
  ...listeSorguAlanlari(['no', 'firma', 'firmaKodu', 'siparisTarihi', 'termin', 'tutar', 'durum', 'kaynak', 'musteriSiparisNo', 'proje', 'odemeKosulu', 'aciklama', 'kayitIzi', 'onaylayan']),
  ara: z.string().trim().max(80).optional(),
  durum: siparisDurumuSemasi.optional(),
  firmaId: z.coerce.number<number>().int().positive().max(2147483647).optional(),
  // 3425 a: verilmezse süzülmez (başka modüllerin okuması değişmez); sipariş sayfası her zaman gönderir.
  arsiv: z.enum(['evet', 'hayir']).optional(),
  // 3854: malzeme sayfasının Satış sekmesi; verilirse yalnız bu kartı kaleminde taşıyan siparişler.
  malzemeNo: z.coerce.number<number>().int().positive().max(2147483647).optional(),
  // 4827: yalnız siparişten fazla sevke alınmış kalemi olanlar (kabul edilmiş fazla dahil).
  fazla: z.literal('evet').optional(),
});

// 3438 a: kart ailesinin yürürlükteki kartı; kalem yürürlükteki kartla değilse seçim ona yönlenir.
export const kalemRevizyonuSemasi = z.object({
  etiket: z.string().nullable(),
  yururlukte: z.boolean(),
  yururluktekiNo: z.number().int(),
  yururluktekiKodu: z.string(),
  yururluktekiEtiketi: z.string().nullable(),
});
export type KalemRevizyonu = z.output<typeof kalemRevizyonuSemasi>;
// 4612 a: satış belgesinde (teklif, sipariş) başlığın ve kalemin projesi.
export const satisProjesiOzetiSemasi = z.object({ id: z.number().int(), kod: z.string(), ad: z.string() });
export const siparisSatiriSemasi = z.object({
  id: z.number().int(),
  sira: z.number().int(),
  malzemeNo: z.number().int(),
  // Kod, ad ve birim malzemeden okunur; bulunamazsa null (uydurulmaz).
  malzemeKodu: z.string().nullable(),
  malzemeAdi: z.string().nullable(),
  // 2120: kartın Açıklama 1-3'ü, dolu olanlar sırasıyla; kart iptal ya da açıklamasızsa boş.
  aciklamalar: z.array(z.string()),
  birim: z.string().nullable(),
  miktar: ondalikMetinSemasi,
  // Fiyatsız kalemde (201 a) ya da fiyatı görmeyene (180) null.
  birimFiyat: ondalikMetinSemasi.nullable(),
  tutar: ondalikMetinSemasi.nullable(),
  termin: tarihSemasi.nullable(),
  aciklama: z.string().nullable(),
  // Kaydedilmiş partiler; boşsa kalem tek seri partidir.
  partiler: z.array(z.object({ id: z.number().int(), emirTuru: z.enum(EMIR_TURLERI), adet: ondalikMetinSemasi, rotaId: z.number().int().nullable() })),
  // 4323 a: kaydedilmiş teslim takvimi, sırasıyla; boşsa kalem tek terminlidir. Alanı taşımayan cevap (eski sabit cevaplar) takvimsiz sayılır; sunucu her zaman yazar.
  teslimTakvimi: z.array(z.object({ id: z.number().int(), sira: z.number().int(), adet: ondalikMetinSemasi, termin: tarihSemasi })).optional(),
  karsilama: z.enum(KARSILAMA_YOLLARI),
  // SIP-19 (3254 a): kaleme üretim emri bağlı; onayı geri alınmış siparişte bu kalemde yalnız termin değişir.
  emreBagli: z.boolean(),
  // 3438 a: kartın revizyonu; kart revizyon ailesinde değilse null.
  revizyon: kalemRevizyonuSemasi.nullable(),
  eskiRevizyonGerekcesi: z.string().nullable(),
  // 3996 a: kalem sipariş biriminde girildiyse girilen hali (miktar ve fiyat o birimde; katsayı kayıt anındaki). `miktar` ve
  // `birimFiyat` yukarıda kartın birimindedir. Fiyatı görmeyene birimFiyat null.
  // Alanı taşımayan eski sabit cevaplar (ekran testleri) birimsiz kalem sayılır.
  siparisBirimi: z.object({
    id: z.number().int(), ad: z.string(), katsayi: ondalikMetinSemasi, miktar: ondalikMetinSemasi, birimFiyat: ondalikMetinSemasi.nullable(),
  }).nullable().default(null),
  // 4515 (2 a): Logo'dan alınmış kartın onay uyarısı ("Kart onay bekliyor" ya da reddedildi); kart aktifse null. Alanı taşımayan eski sabit cevaplar uyarısızdır; sunucu her zaman yazar.
  kartUyarisi: z.string().nullable().optional(),
  // 4612 a: kalemin projesi. Alanı taşımayan eski sabit cevaplar projesizdir; sunucu her zaman yazar.
  proje: satisProjesiOzetiSemasi.nullable().optional(),
});

export const siparisSemasi = z.object({
  id: z.number().int(),
  no: z.string(),
  durum: siparisDurumuSemasi,
  firmaId: z.number().int(),
  // Firma adı müşteri-tedarikçiden okunur; bulunamazsa null.
  firmaAd: z.string().nullable(),
  // 3399 a: kendi firma kodumuz; eski kayıtta null.
  firmaKodu: z.string().nullable(),
  musteriSiparisNo: z.string().nullable(),
  siparisTarihi: tarihSemasi,
  // 4763 S3: yalnız Logo'dan termini olmadan gelen siparişte null; elle açılan siparişte termin zorunludur.
  termin: tarihSemasi.nullable(),
  paraBirimi: z.string(),
  kdvOrani: ondalikMetinSemasi,
  odemeKosulu: z.string().nullable(),
  aciklama: z.string().nullable(),
  // KDV hariç toplam, KDV ve genel toplam; satır tutarları iki ondalığa yuvarlanarak toplanır. Fiyatsız kalem varsa ya da fiyatı
  // görmeyene null.
  araToplam: ondalikMetinSemasi.nullable(),
  kdvTutari: ondalikMetinSemasi.nullable(),
  genelToplam: ondalikMetinSemasi.nullable(),
  cezaOraniGun: ondalikMetinSemasi.nullable(),
  cezaTavaniOrani: ondalikMetinSemasi.nullable(),
  odemeVadesiGun: z.number().int().nullable(),
  iptalNedeni: z.string().nullable(),
  olusturma: zamanSemasi,
  guncelleme: zamanSemasi.nullable(),
  onayZamani: zamanSemasi.nullable(),
  surum: surumSemasi,
  // 3425 a: iptal edilip arşive kalkan sipariş; kim ve ne zaman. Arşivde değilse null.
  arsiv: z.object({ an: zamanSemasi, kisi: z.string().nullable() }).nullable(),
  // 3455-3: Excel'den toplu yüklendi; 3455-logo c: Logo'daki kaydına elle bağlanacak (gönderim değil). İsteğe bağlı: sunucu her zaman yazar.
  topluYukleme: z.boolean().optional(),
  logoBaglanacak: z.boolean().optional(),
  // 4612 a: siparişin (başlık) projesi; isteğe bağlı: sunucu her zaman yazar.
  proje: satisProjesiOzetiSemasi.nullable().optional(),
});

// 5050: kayıt Logo'dan alınarak açıldı. İsteğe bağlı: sunucu liste ve ayrıntıda her zaman yazar.
const logodanAlindi = z.boolean().optional();
// acilisUyarilari (5666): yalnız onay cevabında; açılan emirlerin onayı durdurmayan uyarıları.
// iptalEdilenEmirler (5819): yalnız kapatma cevabında; siparişle birlikte iptal edilen başlamamış emirlerin numaraları.
export const siparisAyrintiSemasi = siparisSemasi.extend({
  satirlar: z.array(siparisSatiriSemasi), logodanAlindi, onaylayan: z.string().nullable().optional(), acilisUyarilari: z.array(z.string()).optional(), iptalEdilenEmirler: z.array(z.string()).optional(),
});

// Listede siparişin kalemleri (kalem kalem görünüm, 4457). Fiyatı görmeyene birimFiyat, tutar ve sipariş birimi fiyatı null.
export const siparisListeKalemiSemasi = z.object({
  id: z.number().int(),
  sira: z.number().int(),
  malzemeKodu: z.string().nullable(),
  malzemeAdi: z.string().nullable(),
  birim: z.string().nullable(),
  miktar: ondalikMetinSemasi,
  birimFiyat: ondalikMetinSemasi.nullable(),
  tutar: ondalikMetinSemasi.nullable(),
  termin: tarihSemasi.nullable(),
  siparisBirimi: z.object({ ad: z.string(), miktar: ondalikMetinSemasi, birimFiyat: ondalikMetinSemasi.nullable() }).nullable(),
  proje: satisProjesiOzetiSemasi.nullable().optional(),
});
// Alanı taşımayan eski sabit cevaplar (ekran testleri) kalemsiz sayılır; sunucu her zaman yazar.
export const siparisListeSatiriSemasi = siparisSemasi.extend({
  kalemler: z.array(siparisListeKalemiSemasi).optional(), logodanAlindi, iz: kayitIziSemasi.optional(), onaylar: kayitOnaylariSemasi.optional(),
});
export const siparisListesiCevabi = listeCevapSemasi(siparisListeSatiriSemasi);
// Alan sözleşmedeki adıdır (termin, birimFiyat ...); kalemSira başlık alanında null. Fiyat görmeyene fiyat değişikliğinin eski ve yeni değeri null.
export const siparisRevizyonDegisikligiSemasi = z.object({
  alan: z.string(), kalemSira: z.number().int().nullable(), eski: z.string().nullable(), yeni: z.string().nullable(), fiyat: z.boolean(),
});
export const siparisRevizyonuSemasi = z.object({
  revNo: z.number().int(),
  gerekce: z.string(),
  kisi: z.string().nullable(),
  an: zamanSemasi,
  degisiklikler: z.array(siparisRevizyonDegisikligiSemasi),
  // Sürüm verildiğinde sipariş Logo'ya gitmişti: Logo'daki kayıt elle güncellenir.
  logoGitmisti: z.boolean(),
  // 3637: sürüm teklifin kabul sonrası sürümünden "Siparişe uygula" ile geldiyse o sürümün no'su; elle açılan sürümde null.
  kaynakSurumNo: z.number().int().nullable(),
});
export const siparisRevizyonlariCevabi = z.object({ revizyonlar: z.array(siparisRevizyonuSemasi) });

// 4895: adet değişikliğinin kaydedilmeden önce sorulan etkisi. Adetler kartın birimindedir; tutar ve para birimi hiç yazılmaz (fiyatı
// görmeyen de onaylar). ozet kararın özetidir: üretilen adet ve yeni emrin numarası girmez, yalnız karar değişince yeniden sorulur.
export const ADET_ETKISI_ISLEMLERI = ['buyur', 'kuculur', 'iptal', 'yeni'] as const;
export const adetEtkisiSemasi = z.object({
  ozet: z.string(),
  kalemler: z.array(z.object({
    satirId: z.number().int(), sira: z.number().int(), malzemeKodu: z.string().nullable(), malzemeAdi: z.string().nullable(), birim: z.string().nullable(),
    eski: z.number(), yeni: z.number(), sevkEdilen: z.number(),
    emirler: z.array(z.object({
      no: z.string().nullable(), tur: z.enum(EMIR_TURLERI), islem: z.enum(ADET_ETKISI_ISLEMLERI), eski: z.number().nullable(), yeni: z.number(), rota: z.string().nullable(),
    })),
    notlar: z.array(z.string()),
  })),
  uyarilar: z.array(z.string()),
});
export type AdetEtkisi = z.output<typeof adetEtkisiSemasi>;


export type SiparisDurumu = z.output<typeof siparisDurumuSemasi>;
export type SiparisEkleGovdesi = z.input<typeof siparisEkleGovdesi>;
export type SiparisEkleVerisi = z.output<typeof siparisEkleGovdesi>;
export type LogodanSiparisVerisi = z.output<typeof logodanSiparisGovdesi>;
export type SiparisGuncelleGovdesi = z.input<typeof siparisGuncelleGovdesi>;
export type SiparisGuncelleVerisi = z.output<typeof siparisGuncelleGovdesi>;
export type SiparisSatiriVerisi = z.output<typeof siparisSatiriGovdesi>;
export type PartiVerisi = z.output<typeof partiGovdesi>;
export type SiparisListesiSorgusu = z.input<typeof siparisListesiSorgusu>;
export type SiparisListesiSuzgeci = z.output<typeof siparisListesiSorgusu>;
export type Siparis = z.output<typeof siparisSemasi>;
export type SiparisSatiri = z.output<typeof siparisSatiriSemasi>;
export type SiparisAyrintisi = z.output<typeof siparisAyrintiSemasi>;
export type SiparisListesiCevabi = z.output<typeof siparisListesiCevabi>;
export type SiparisListeKalemi = z.output<typeof siparisListeKalemiSemasi>;
export type SiparisListeSatiri = z.output<typeof siparisListeSatiriSemasi>;
export type SiparisRevizyonGovdesi = z.input<typeof siparisRevizyonGovdesi>;
export type SiparisRevizyonVerisi = z.output<typeof siparisRevizyonGovdesi>;
export type SiparisRevizyonu = z.output<typeof siparisRevizyonuSemasi>;
export type SiparisRevizyonDegisikligi = z.output<typeof siparisRevizyonDegisikligiSemasi>;
export type SiparisRevizyonlariCevabi = z.output<typeof siparisRevizyonlariCevabi>;

// ---- Satış teklifi (soru 148): talep satırları, fiyatlı sürümler, kabul edilen sürümden sipariş ----

// 291 a: iskontosu eşiği aşan sürüm müdür onaylayana dek 'onay-bekliyor'da kalır, müşteriye gitmez.
export const TEKLIF_DURUMLARI = ['yeni', 'onay-bekliyor', 'verildi', 'revizyon', 'kabul', 'red', 'siparis'] as const;
// Yüzde; bu oranın üstündeki iskonto `siparisler.iskonto-onayla` ister (eşitlik onaysız geçer).
export const ISKONTO_ONAY_ESIGI = 10;
export const teklifDurumuSemasi = z.enum(TEKLIF_DURUMLARI);

const ISKONTO = /^\d{1,2}(\.\d{1,2})?$/;
export const iskontoSemasi = z.string().trim().regex(ISKONTO, 'İskonto 0 ile 99.99 arasında, en çok iki ondalıklı olmalı.');

const YERLILIK = /^(100(\.0{1,2})?|\d{1,2}(\.\d{1,2})?)$/;
export const yerlilikSemasi = z.string().trim().regex(YERLILIK, 'Yerlilik oranı 0 ile 100 arasında, en çok iki ondalıklı olmalı.');

const kalemMetni = (azami: number) => z.string().max(azami, `En çok ${azami} karakter.`).nullable().transform((m) => m?.trim() || null).optional();
export const teklifSatiriGovdesi = z.object({
  // Kartı henüz açılmamış parça tanımla girilir; siparişe dönüşmeden kart bağlanır (TKL-06).
  malzemeNo: z.number().int().positive().nullish().transform((m) => m ?? null),
  tanim: z.string().trim().min(1, 'Satır tanımı zorunlu.').max(200, 'En çok 200 karakter.'),
  miktar: miktarSemasi,
  // 3400-2: kartsız kalemin birimi (malzeme birim listesinden); karta bağlı kalemde kartın birimi geçerlidir, gelen yok sayılır.
  birim: z.string().trim().max(40, 'En çok 40 karakter.').nullish().transform((b) => (b ? b : null)),
  // 3400-3: kartta oran yoksa kalemde girilen yerlilik oranı (yüzde); kartta varsa kartınki yazılır.
  yerlilikOrani: yerlilikSemasi.nullish().transform((y) => y ?? null),
  // 4341: satış birimi (Sistem Ayarları > Siparişler > Satış birimleri); verilirse miktar bu birimdedir, sunucu kalemin birimine çevirir.
  siparisBirimiId: z.number().int().positive().nullish().transform((b) => b ?? null),
  // 4612 a: kalemin projesi; boşsa başlığın projesi. ayriProje kaleme ayrı yeni müşteri projesi açar (projeId yok sayılır).
  projeId: z.number().int().positive().nullable().optional(),
  ayriProje: z.boolean().optional(),
  // 5044: kişinin yazdığı kalem açıklaması (kartınki değil) ve müşterinin parça kodu; ikisi birlikte sipariş kaleminin açıklamasına
  // sığar. Alan hiç gelmezse kayıtlı değer kalır (dağıtımdan önce açılmış ekran silmesin); boş ya da null siler.
  aciklama: kalemMetni(400),
  musteriKodu: kalemMetni(60),
});

const teklifAlanlari = {
  firmaId: z.number().int().positive(),
  // 3399 a: kendi firma kodumuz; yalnız açılışta okunur (boşsa varsayılan), numara bu kodla verilir, sonra değişmez.
  firmaKodu: secilenFirmaKodu.optional(),
  baslik: z.string().trim().min(1, 'Başlık zorunlu.').max(200, 'En çok 200 karakter.'),
  paraBirimi: paraBirimiSemasi.prefault('TRY'),
  istenenTarih: tarihSemasi.nullish().transform((t) => t ?? null),
  aciklama: istege(1000),
  satirlar: z.array(teklifSatiriGovdesi).min(1, 'Teklifte en az bir satır olmalı.').max(SATIR_EN_COK, `Teklifte en çok ${SATIR_EN_COK} satır olabilir.`),
  // 4612 a: başlığın projesi. Boşsa ilk kayıtta müşteri projesi kendiliğinden açılır, sonraki kayıtta var olan kalır.
  projeId: z.number().int().positive().nullable().optional(),
  // Açılan projenin adı (boşsa teklif başlığı); sonraki kayıtta doluysa başlık projesinin adı bununla değişir.
  projeAdi: istege(200).optional(),
};

export const teklifEkleGovdesi = z.object(teklifAlanlari);
// Talep yalnız ilk sürüm verilmeden düzenlenir (TKL-03); satırlar bütün olarak yeniden yazılır.
export const teklifGuncelleGovdesi = z.object({ ...teklifAlanlari, ...beklenenSurum });

// Kâr maliyet üstü yüzdedir (44): fiyat = birim maliyet x (1 + kâr / 100).
export const karOraniSemasi = z.string().trim().regex(ORAN, 'Kâr oranı en çok iki ondalıklı bir yüzde olmalı (örnek: 25).');
// 3301: termin yerleşimi. 'arkaya': plan dondurulur, teklif mevcut yükün ardına eklenir, hiçbir sipariş kaymaz; istenen termin verilirse
// yalnız yetişip yetişmediği söylenir. 'geriye': istenen terminden geriye en geç başlamayla, atölye yeniden dağıtır; geciken sipariş
// plancı onayı ister (63 b). Verilmezse istenen terminin varlığından çıkar (boş: arkaya, dolu: geriye); bu, 3301'den önceki davranıştır.
// 3326 'baslat': plan dondurulur, teklif başlangıç gününden önce başlamaz (malzeme, müşteri onayı); kimse kaymaz, onay doğmaz.
export const TERMIN_YERLESIMLERI = ['arkaya', 'geriye', 'baslat'] as const;
export const GERIYE_TERMIN_ZORUNLU = 'Terminden geriye yerleşimde istenen termin zorunlu.';
export const BASLAT_TARIHI_ZORUNLU = 'Seçilen günde başlatmada başlangıç günü zorunlu.';
const yerlesimAlani = z.enum(TERMIN_YERLESIMLERI).nullish().transform((y) => y ?? null);
const yerlesimDenetimi = (d: { istenenTermin: string | null; yerlesim: TerminYerlesimi | null; baslangic: string | null }, ctx: z.RefinementCtx): void => {
  if (d.yerlesim === 'geriye' && d.istenenTermin === null) ctx.addIssue({ code: 'custom', path: ['istenenTermin'], message: GERIYE_TERMIN_ZORUNLU });
  if (d.yerlesim === 'baslat' && d.baslangic === null) ctx.addIssue({ code: 'custom', path: ['baslangic'], message: BASLAT_TARIHI_ZORUNLU });
};
const baslangicAlani = tarihSemasi.nullish().transform((t) => t ?? null);
export const terminYerlesimi = (istenenTermin: string | null, yerlesim: TerminYerlesimi | null): TerminYerlesimi =>
  yerlesim ?? (istenenTermin === null ? 'arkaya' : 'geriye');

// 49, 48 b: verilen sürüm planda satış taslağı olarak yer tutar. İstenen termin boşsa teklif planın arkasına eklenir.
export const planTaslagiGovdesi = z.object({
  karOrani: karOraniSemasi,
  istenenTermin: tarihSemasi.nullish().transform((t) => t ?? null),
  yerlesim: yerlesimAlani,
  baslangic: baslangicAlani,
}).superRefine(yerlesimDenetimi);
export const PLAN_TASLAGI_GECERLILIK = 'Satış taslağı geçerlilik tarihine kadar yer tutar; geçerlilik tarihi zorunlu.';
export const PLAN_TASLAGI_TERMINI = 'Plan taslağıyla verilen sürümün termini denemeden gelir; termin elle girilmez.';

const surumKosullari = {
  iskontoOrani: iskontoSemasi.prefault('0'),
  // 3461: sürümün KDV oranı; ekran zorunlu tutar. Eski istemciden boş gelirse sürüm oransız yazılır (null, uydurulmaz).
  kdvOrani: kdvOraniSemasi.nullish().transform((k) => k ?? null),
  teslimGun: z.number().int().min(1).max(365).nullish().transform((t) => t ?? null),
  odemeKosulu: istege(200),
  gecerlilik: tarihSemasi.nullish().transform((t) => t ?? null),
  aciklama: istege(1000),
  // 59-60 a: teklifteki termin günü. Plan taslağıyla verilen sürümde sunucu denemeden yazar; elle (plansız) sürümde buradan gelir.
  terminTarihi: tarihSemasi.nullish().transform((t) => t ?? null),
  // Sıfır fiyat ya da geçmiş geçerlilikle verilen sürümde zorunlu (paylasilan/teklif-uyarisi.ts); gerekmeyen sürümde yazılmaz.
  gerekce: istege(TEKLIF_GEREKCESI_EN_COK),
};
export const teklifSurumuGovdesi = z.object({
  ...beklenenSurum,
  // Talep satırlarının her biri için birim fiyat, satır sırasıyla (TKL-04). Satış birimli satırda fiyat satış birimindedir (4341).
  fiyatlar: z.array(z.object({ satirId: z.number().int().positive(), birimFiyat: birimFiyatSemasi })).min(1).max(SATIR_EN_COK),
  ...surumKosullari,
  // Boşsa sürüm elle verilmiştir ve teklifin plandaki satış taslağı kalkar.
  planTaslagi: planTaslagiGovdesi.nullish().transform((p) => p ?? null),
})
  .refine((g) => g.planTaslagi === null || g.gecerlilik !== null, { message: PLAN_TASLAGI_GECERLILIK, path: ['gecerlilik'] })
  .refine((g) => g.planTaslagi === null || g.terminTarihi === null, { message: PLAN_TASLAGI_TERMINI, path: ['terminTarihi'] });
// 4687 D2: verilmiş teklif düzenlenir, sonuç yeni sürümdür. Müşteri, konu, para birimi ve firma kodu eski sürümlerin formunda da basıldığı için
// değişmez; gövdede gelirse reddedilir. Kalemlerin fiyatı satırın içindedir (TKL-04).
export const teklifDuzenleGovdesi = z.strictObject({
  ...beklenenSurum,
  istenenTarih: teklifAlanlari.istenenTarih,
  aciklama: teklifAlanlari.aciklama,
  satirlar: z.array(teklifSatiriGovdesi.extend({ birimFiyat: birimFiyatSemasi })).min(1, 'Teklifte en az bir satır olmalı.').max(SATIR_EN_COK, `Teklifte en çok ${SATIR_EN_COK} satır olabilir.`),
  kosullar: z.strictObject(surumKosullari),
});
export const teklifNotGovdesi = z.object({
  ...beklenenSurum,
  not: z.string().trim().min(1, 'Not zorunlu.').max(500, 'En çok 500 karakter.'),
});
export const teklifKabulGovdesi = z.object({ ...beklenenSurum, surumNo: z.number().int().min(1).max(99), gerekce: istege(TEKLIF_GEREKCESI_EN_COK) });
// 3637: kabul edilen teklif sürümünün fiyatlarını siparişe uygular (onaylı siparişin yeni sürümü). `surum` teklifin, `siparisSurum` siparişin
// okunan sürümüdür; ikisinden biri eskidiyse sunucu çakışma verir. Gerekçe siparişin sürüm gerekçesine teklif no ve sürümle birlikte yazılır.
export const TEKLIF_UYGULAMA_GEREKCESI_EN_COK = 400;
export const teklifSiparisUygulaGovdesi = z.object({
  ...beklenenSurum,
  siparisSurum: surumSemasi,
  surumNo: z.number().int().min(1).max(99),
  gerekce: z.string().trim().min(REVIZYON_GEREKCESI_EN_AZ, 'Değişiklik gerekçesi zorunlu (en az 3 harf).').max(TEKLIF_UYGULAMA_GEREKCESI_EN_COK, `En çok ${TEKLIF_UYGULAMA_GEREKCESI_EN_COK} karakter.`),
});
// 3419 a: fiyatı verilmiş, siparişe dönmemiş teklif silinmez, arşivlenir; neden zorunlu, not isteğe bağlı. Arşiv geri alınır.
export const TEKLIF_ARSIV_NEDENLERI = ['tekrar', 'yanlis-firma', 'deneme', 'diger'] as const;
export const teklifArsivNedeniSemasi = z.enum(TEKLIF_ARSIV_NEDENLERI, { error: 'Arşiv nedeni seçin.' });
export const teklifArsivGovdesi = z.object({
  ...beklenenSurum,
  neden: teklifArsivNedeniSemasi,
  not: z.string().trim().max(500, 'En çok 500 karakter.').nullish().transform((v) => (v === undefined || v === null || v === '' ? null : v)),
});
export const teklifSilGovdesi = z.object(beklenenSurum);
// 4612 a: teklifin başlık ve kalem projeleri siparişe dönene kadar değişir; seçilen proje aynı müşterinin açık müşteri projesidir.
export const teklifProjeGovdesi = z.object({
  ...beklenenSurum,
  projeId: z.number().int().positive(),
  projeAdi: istege(200),
  satirlar: z.array(z.object({ satirId: z.number().int().positive(), projeId: z.number().int().positive() })).max(SATIR_EN_COK),
});
export type TeklifProjeVerisi = z.output<typeof teklifProjeGovdesi>;
export const teklifProjeSecenegiSemasi = satisProjesiOzetiSemasi;
export type TeklifProjeSecenegi = z.output<typeof teklifProjeSecenegiSemasi>;
export const teklifProjeSecenekleriSorgusu = z.object({ firmaId: z.coerce.number<number>().int().positive().max(2147483647) });
export const teklifProjeSecenekleriCevabi = z.object({ projeler: z.array(teklifProjeSecenegiSemasi) });
export type TeklifProjeSecenekleriCevabi = z.output<typeof teklifProjeSecenekleriCevabi>;
export const teklifSilmeCevabi = z.object({ id: z.number().int(), no: z.string() });
export type TeklifArsivNedeni = z.output<typeof teklifArsivNedeniSemasi>;
export type TeklifArsivVerisi = z.output<typeof teklifArsivGovdesi>;
export type TeklifSilmeCevabi = z.output<typeof teklifSilmeCevabi>;
export const iskontoOnayGovdesi = z.object(beklenenSurum);
export const kartBaglaGovdesi = z.object({ ...beklenenSurum, malzemeNo: z.number().int().positive() });
export const siparisDonusumGovdesi = z.object({
  ...beklenenSurum,
  musteriSiparisNo: istege(40),
  siparisTarihi: tarihSemasi,
  termin: tarihSemasi,
  kdvOrani: kdvOraniSemasi,
  cezaOraniGun: cezaOraniSemasi.nullish().transform((v) => v ?? null),
  cezaTavaniOrani: cezaTavaniSemasi.nullish().transform((v) => v ?? null),
  odemeVadesiGun: odemeVadesiSemasi.nullish().transform((v) => v ?? null),
}).refine((g) => g.termin >= g.siparisTarihi, TARIH_SIRASI);

export const teklifSatirParametresi = z.object({
  id: z.coerce.number<number>().int().positive().max(2147483647),
  satirId: z.coerce.number<number>().int().positive().max(2147483647),
});

export const teklifListesiSorgusu = z.object({
  ...listeSorguAlanlari(['no', 'durum', 'firma', 'firmaKodu', 'istenen', 'surum', 'olusturma', 'kaynak', 'proje', 'tutar', 'siparis', 'musteriSiparisNo', 'musteriRfqNo', 'kayitIzi', 'onaylayan']),
  ara: z.string().trim().max(80).optional(),
  durum: teklifDurumuSemasi.optional(),
  firmaId: z.coerce.number<number>().int().positive().max(2147483647).optional(),
  // 3419 a: arşivdeki teklifler yalnız arşiv sekmesinde; öbür sekmelerde ve sayılarda yoktur.
  arsiv: z.enum(['evet', 'hayir']).prefault('hayir'),
  // 3854: malzeme sayfasının Satış sekmesi; verilirse yalnız bu kartı talep satırında taşıyan teklifler.
  malzemeNo: z.coerce.number<number>().int().positive().max(2147483647).optional(),
});

export const teklifSatiriSemasi = z.object({
  id: z.number().int(),
  sira: z.number().int(),
  malzemeNo: z.number().int().nullable(),
  malzemeKodu: z.string().nullable(),
  // 2120: kartın adı ve Açıklama 1-3'ü; kartsız satırda null ve boş.
  malzemeAdi: z.string().nullable(),
  aciklamalar: z.array(z.string()),
  tanim: z.string(),
  // 3400-2: kalemin birimi; kartsız kalemde seçilen, karta bağlı kalemde kartın birimi; ikisi de yoksa null.
  birim: z.string().nullable(),
  miktar: ondalikMetinSemasi,
  // 3400-3: talep kaydında yazılan yerlilik oranı (yüzde); girilmediyse null.
  yerlilikOrani: ondalikMetinSemasi.nullable(),
  // 4341: satış biriminde girilen hal; miktar yukarıda kalemin birimindedir. Katsayı kayıt anındaki kopyadır, tanım değişse de kalır.
  siparisBirimi: z.object({ id: z.number().int(), ad: z.string(), katsayi: ondalikMetinSemasi, miktar: ondalikMetinSemasi }).nullable(),
  // 4612 a: kalemin projesi; 4612'den önceki teklifte null.
  proje: teklifProjeSecenegiSemasi.nullable().optional(),
  // 5044: kalemde yazılan açıklama ve müşterinin parça kodu; yazılmadıysa null.
  aciklama: z.string().nullable().optional(),
  musteriKodu: z.string().nullable().optional(),
});

export const teklifSurumuSemasi = z.object({
  surumNo: z.number().int(),
  iskontoOrani: ondalikMetinSemasi,
  teslimGun: z.number().int().nullable(),
  terminTarihi: tarihSemasi.nullable(),
  odemeKosulu: z.string().nullable(),
  gecerlilik: tarihSemasi.nullable(),
  aciklama: z.string().nullable(),
  olusturma: zamanSemasi,
  // İskontolu birim fiyat sipariş satırına giden fiyattır (dört ondalık); tutar iki ondalık.
  // 4341: satış birimli satırda birimFiyati girilen fiyattır (satış biriminde); birimFiyat kalemin birimine çevrilmiş haldir. Öteki satırda null.
  fiyatlar: z.array(z.object({
    satirId: z.number().int(), birimFiyat: ondalikMetinSemasi, iskontoluFiyat: ondalikMetinSemasi, tutar: ondalikMetinSemasi, birimFiyati: ondalikMetinSemasi.nullable(),
  })),
  toplam: ondalikMetinSemasi,
  // 3461: oran girilmeden verilmiş sürümde üçü de null; KDV toplamdan iki ondalıkla hesaplanır (siparişteki gibi).
  kdvOrani: ondalikMetinSemasi.nullable(),
  kdvTutari: ondalikMetinSemasi.nullable(),
  genelToplam: ondalikMetinSemasi.nullable(),
  // 291 a: eşiği aşan iskontoyu onaylayan ve anı; onay gerekmeyen ya da bekleyen sürümde null.
  iskontoOnaylayan: z.string().nullable(),
  iskontoOnayAni: zamanSemasi.nullable(),
  // 4935 (SIP-5 a): sürüm onay istiyor mu ve iskontodan başka nedeni. Tutar iskonto öncesi, KDV hariç toplamdır. Para birimleri farklıysa kur teklifin,
  // sinirKuru sınırın TL kurudur; null ise kayıtlı kur yoktur, kurEski ise tutar sınırı aşmaz ama kur eskidir. Fiyat görmeyene yalnız `gerekir` gider.
  onay: z.object({
    gerekir: z.boolean(), indirim: ondalikMetinSemasi.nullable(),
    tutar: z.object({
      tutar: ondalikMetinSemasi, sinir: ondalikMetinSemasi, paraBirimi: z.string(), kur: ondalikMetinSemasi.nullable(), sinirKuru: ondalikMetinSemasi.nullable(),
      kurGunu: tarihSemasi.nullable(), kurEski: z.boolean(),
    }).nullable(),
  }),
});

export const teklifSemasi = z.object({
  id: z.number().int(),
  no: z.string(),
  durum: teklifDurumuSemasi,
  firmaId: z.number().int(),
  firmaAd: z.string().nullable(),
  // 3399 a: kendi firma kodumuz; eski kayıtta null.
  firmaKodu: z.string().nullable(),
  baslik: z.string(),
  paraBirimi: z.string(),
  istenenTarih: tarihSemasi.nullable(),
  aciklama: z.string().nullable(),
  not: z.string().nullable(),
  kabulSurumu: z.number().int().nullable(),
  siparisId: z.number().int().nullable(),
  sonSurumNo: z.number().int().nullable(),
  olusturma: zamanSemasi,
  guncelleme: zamanSemasi.nullable(),
  surum: surumSemasi,
  // 3419 a: silme düğmesi açana ve onay yetkilisine çizilir; asıl denetim sunucudadır.
  olusturanId: z.number().int(),
  arsiv: z.object({ an: zamanSemasi, kisi: z.string().nullable(), neden: teklifArsivNedeniSemasi, not: z.string().nullable() }).nullable(),
  // 3829 dilim 4a: teklif satış RFQ'sundan hazırlandıysa o RFQ; RFQ'suz teklifte null.
  rfqId: z.number().int().nullable(),
  rfqNo: z.string().nullable(),
  // 4612 a: başlığın müşteri projesi; 4612'den önceki teklifte null.
  proje: teklifProjeSecenegiSemasi.nullable().optional(),
});

export const teklifAyrintiSemasi = teklifSemasi.extend({
  logodanAlindi,
  satirlar: z.array(teklifSatiriSemasi),
  // 4687 D2: `satirlar` geçerli kalemlerdir (kabul edilen, yoksa son sürümünki). Kalemleri değişmiş teklifte öteki sürümlerin kalemleri burada;
  // sürümün kalemleri fiyatlar[].satirId ile bulunur. Kalemi hiç değişmemiş teklifte alan yoktur.
  eskiSatirlar: z.array(teklifSatiriSemasi).optional(),
  surumler: z.array(teklifSurumuSemasi),
  // 3637: siparişe dönmüş teklifte siparişin şu an hangi teklif sürümünün fiyatlarında olduğu; sipariş elle değiştirildiyse ya da
  // eski kayıtsa null (uydurulmaz). Siparişe dönmemiş teklifte de null.
  siparisteSurumNo: z.number().int().nullable(),
  // 3461: sürüm verirken seçilecek KDV oranları finansın bugün geçerli oranlarıdır; genel en yüksek orandır, oran tanımlı değilse null.
  kdvSecenekleri: z.object({ oranlar: z.array(ondalikMetinSemasi), genel: ondalikMetinSemasi.nullable() }),
});
export const teklifListesiCevabi = listeCevapSemasi(teklifSemasi);

export type TeklifDurumu = z.output<typeof teklifDurumuSemasi>;
export type TeklifEkleGovdesi = z.input<typeof teklifEkleGovdesi>;
export type TeklifEkleVerisi = z.output<typeof teklifEkleGovdesi>;
export type TeklifGuncelleVerisi = z.output<typeof teklifGuncelleGovdesi>;
export type TeklifSurumuVerisi = z.output<typeof teklifSurumuGovdesi>;
export type TeklifDuzenleGovdesi = z.input<typeof teklifDuzenleGovdesi>;
export type TeklifDuzenleVerisi = z.output<typeof teklifDuzenleGovdesi>;
export type SiparisDonusumVerisi = z.output<typeof siparisDonusumGovdesi>;
export type TeklifSiparisUygulaVerisi = z.output<typeof teklifSiparisUygulaGovdesi>;
export type TeklifListesiSuzgeci = z.output<typeof teklifListesiSorgusu>;
export type Teklif = z.output<typeof teklifSemasi>;
export type TeklifAyrintisi = z.output<typeof teklifAyrintiSemasi>;
export type TeklifSatiri = z.output<typeof teklifSatiriSemasi>;
export type TeklifSurumu = z.output<typeof teklifSurumuSemasi>;
export type TeklifListesiCevabi = z.output<typeof teklifListesiCevabi>;
// 180: teklif fiyatı, iskontosu ve toplamı yalnız `siparisler.fiyat-oku` olana gider; olmayana uç null verir (teklif yine görünür).
// Modül içi ve disari teklif tipleri dolu kalır; null yalnız uç cevabındadır.
const fiyat = ondalikMetinSemasi.nullable();
export const teklifSurumuCevapSemasi = teklifSurumuSemasi.extend({
  iskontoOrani: fiyat,
  fiyatlar: z.array(z.object({ satirId: z.number().int(), birimFiyat: fiyat, iskontoluFiyat: fiyat, tutar: fiyat, birimFiyati: fiyat })),
  toplam: fiyat,
});
export const teklifAyrintiCevabi = teklifAyrintiSemasi.extend({ surumler: z.array(teklifSurumuCevapSemasi) });
// 4935: sürüm verirken gösterilen tutar sınırı; girilmemişse tutar null.
export const teklifOnaySiniriCevabi = z.object({ tutar: ondalikMetinSemasi.nullable(), paraBirimi: z.string() });
export type TeklifOnaySiniriCevabi = z.output<typeof teklifOnaySiniriCevabi>;
export const siparisDonusumCevabi = z.object({ teklif: teklifAyrintiCevabi, siparisId: z.number().int() });
export type SiparisDonusumCevabi = z.output<typeof siparisDonusumCevabi>;
export type TeklifSurumuCevabi = z.output<typeof teklifSurumuCevapSemasi>;
export type TeklifAyrintiCevabi = z.output<typeof teklifAyrintiCevabi>;

// Satılabilir kart seçimi: yalnız aktif mamul, yarı mamul ve ticari mal (SIP-02); arama stok kodu ve adda.
export const malzemeSecenekSorgusu = z.object({
  ara: z.string().trim().max(60).optional().transform((m) => (m ? m : null)),
  sayfa: z.coerce.number<number>().int().min(1).max(10_000).prefault(1),
});
export const malzemeSecenegiSemasi = z.object({
  no: z.number().int(),
  kod: z.string(),
  ad: z.string().nullable(),
  tur: z.string(),
  birim: z.string().nullable(),
  aciklamalar: z.array(z.string()),
  // 3400-3: kartın yerlilik oranı (yüzde); yoksa null.
  yerlilikOrani: ondalikMetinSemasi.nullable(),
  revizyon: kalemRevizyonuSemasi.nullable(),
  // 4515 (2 a): Logo'dan alınmış, onay bekleyen kart; seçilir, kalem uyarıyla girer. Alanı taşımayan eski sabit cevaplar aktif kart sayılır; sunucu her zaman yazar.
  onayBekliyor: z.boolean().optional(),
});
export const malzemeSecenekleriCevabi = z.object({
  satirlar: z.array(malzemeSecenegiSemasi), toplam: z.number().int().nullable(), sayfa: z.number().int(), sayfaBoyu: z.number().int(),
});
export type MalzemeSecenegi = z.output<typeof malzemeSecenegiSemasi>;
// 3400-2: teklif kaleminin birim listesi; logo null ise birimin Logo karşılığı tanımlı değildir.
export const birimSecenekleriCevabi = z.object({ birimler: z.array(z.object({ kod: z.string(), logo: z.string().nullable() })) });
export type BirimSecenekleriCevabi = z.output<typeof birimSecenekleriCevabi>;
export type MalzemeSecenekleriCevabi = z.output<typeof malzemeSecenekleriCevabi>;

// ---- Teklif termin ve fiyat denemesi (44) ----
// Teklifin kartlı kalemleri planlama tezgâhının ortak motoruyla mevcut planın arkasına birlikte denenir (64 a); termin ve maliyet
// aynı yerleşimden çıkar. Kartsız kalem denenmez, fiyatı ve termini elle girilir (62 a). Motor yoksa cevap "cozucu-yok" der.
export const terminDenemesiSorgusu = z.object({
  gecerlilik: tarihSemasi.optional().transform((t) => t ?? null),
  istenenTermin: tarihSemasi.optional().transform((t) => t ?? null),
  yerlesim: yerlesimAlani,
  baslangic: baslangicAlani,
}).superRefine(yerlesimDenetimi);
export const denemeTaslagiGovdesi = z.object({
  gecerlilik: tarihSemasi.nullish().transform((t) => t ?? null),
  istenenTermin: tarihSemasi.nullish().transform((t) => t ?? null),
  yerlesim: yerlesimAlani,
  baslangic: baslangicAlani,
  karOrani: karOraniSemasi,
}).superRefine(yerlesimDenetimi);
export const terminOnayGovdesi = z.object(beklenenSurum);

const tutar = ondalikMetinSemasi.nullable();
export const MALIYET_KALEMI_TURLERI = ['malzeme', 'isleme', 'fason', 'genel-gider'] as const;
export const maliyetKalemiSemasi = z.object({
  tur: z.enum(MALIYET_KALEMI_TURLERI),
  ad: z.string(),
  tezgah: z.string().nullable(),
  saat: ondalikMetinSemasi.nullable(),
  tutar,
});
// 61 a: eksik hammadde kartındaki tedarik süresiyle farazi satın alınmış sayılır; ekranda "satın alma ister" görünür.
export const denemeSatinalmaSemasi = z.object({ kod: z.string(), miktar: ondalikMetinSemasi, birim: z.string().nullable(), gelis: zamanSemasi });
export const terminDenemesiKalemiSemasi = z.object({
  satirId: z.number().int(),
  sira: z.number().int(),
  tanim: z.string(),
  malzemeNo: z.number().int().nullable(),
  adet: ondalikMetinSemasi,
  plansiz: z.boolean(),
  yerlesti: z.boolean(),
  bitis: zamanSemasi.nullable(),
  planTermini: tarihSemasi.nullable(),
  malzemeGelisi: zamanSemasi.nullable(),
  satinalma: z.array(denemeSatinalmaSemasi),
  // Toplam fiyat görene, döküm maliyet okuyana gider; görmeyene null. Eksik ücret ya da fiyat varsa toplam null (sıfır uydurulmaz).
  birimMaliyet: tutar,
  toplamMaliyet: tutar,
  dokum: z.array(maliyetKalemiSemasi).nullable(),
  eksikVeri: z.array(z.string()),
  // 3355 a: firması belirlenmemiş fason adımın notu; varsa kalemin termini tahminidir (adım yine yerleşir).
  fasonNotu: z.array(z.string()).optional(),
  // 3384-c a: kalemin hammaddeleri (planın reçetesinden; stok kodu ve stok birimi, tekrarsız); "Logo son alış" önerisi bunlarla sorulur.
  // Eski cevapta yok.
  hammaddeler: z.array(z.object({ kod: z.string(), birim: z.string().nullable() })).optional(),
});
export const kayanSiparisSemasi = z.object({
  siparis: z.string(),
  once: zamanSemasi,
  sonra: zamanSemasi,
  termin: tarihSemasi.nullable(),
  gecikir: z.boolean(),
});
// Plan denemesi şeridi (örnek sayfa): denemenin yerleşimi tezgâh başına; plandaki siparişler, yer tutan satış taslakları ve bu teklif.
// Pencere plan anından termin ya da geçerliliğin iki gün sonrasına kadardır. Motor plan verisi vermezse null.
export const PLAN_BLOGU_TURLERI = ['siparis', 'satis-taslagi', 'teklif'] as const;
export const planBloguSemasi = z.object({
  makineId: z.string(),
  tur: z.enum(PLAN_BLOGU_TURLERI),
  // Sipariş: emir no; satış taslağı: teklif no; bu teklif: kalem sırası ve adım.
  etiket: z.string(),
  kalem: z.number().int().nullable(),
  adim: z.string(),
  baslangic: zamanSemasi,
  bitis: zamanSemasi,
  gecikir: z.boolean(),
});
export const planSeridiSemasi = z.object({
  baslangic: zamanSemasi,
  bitis: zamanSemasi,
  kapaliGunler: z.array(tarihSemasi),
  hatlar: z.array(z.object({ makineId: z.string(), ad: z.string(), fason: z.boolean() })),
  bloklar: z.array(planBloguSemasi),
});
export const terminDenemesiCevabi = z.object({
  durum: z.enum(['hazir', 'cozucu-yok']),
  planSurumu: z.string().nullable(),
  gecerlilik: tarihSemasi.nullable(),
  istenenTermin: tarihSemasi.nullable(),
  yerlesim: z.enum(TERMIN_YERLESIMLERI),
  baslangic: tarihSemasi.nullable(),
  planTermini: tarihSemasi.nullable(),
  // İstenen termin varsa odur, yoksa plan termini; 59 a: geçerlilik tarihinden itibaren gün olarak da yazılır.
  termin: tarihSemasi.nullable(),
  terminGun: z.number().int().nullable(),
  yetisir: z.boolean().nullable(),
  // 63 b: istenen termin başka bir siparişi geciktiriyorsa satış taslağı plancı onayı bekler.
  onayGerekli: z.boolean(),
  satinalmaGerekli: z.boolean(),
  kalemler: z.array(terminDenemesiKalemiSemasi),
  maliyetToplami: tutar,
  genelGiderSaatBasi: tutar,
  // 2661 a, 2669 b: genel gider oranı gizli ayda oran, genel gider payı, kalem ve toplam maliyet null; fiyat önerisi yapılmaz.
  genelGiderGizli: z.boolean(),
  kayanlar: z.array(kayanSiparisSemasi),
  plan: planSeridiSemasi.nullable(),
});

// Adet değişirse (örnek sayfa): bütün kartlı kalemler aynı çarpanla, arkaya eklenerek ayrı ayrı denenir; fiyat istemcide seçili kârla.
export const ADET_CARPANLARI = ['0.5', '1', '2', '4'] as const;
export const adetDenemesiSorgusu = z.object({ gecerlilik: tarihSemasi.optional().transform((t) => t ?? null) });
export const adetDenemesiSatiriSemasi = z.object({
  carpan: z.enum(ADET_CARPANLARI),
  kalemler: z.array(z.object({ satirId: z.number().int(), adet: ondalikMetinSemasi, birimMaliyet: tutar })),
  termin: tarihSemasi.nullable(),
  maliyetToplami: tutar,
});
export const adetDenemesiCevabi = z.object({
  durum: z.enum(['hazir', 'cozucu-yok']), satirlar: z.array(adetDenemesiSatiriSemasi),
  // 2661 a: maliyet ve birim maliyet null, ekran "Gizli" yazar.
  genelGiderGizli: z.boolean(),
});

// Atölyedeki satış taslakları (örnek sayfa): yer tutan, plancı onayı bekleyen ve son 30 günde süresi dolan bütün satış taslakları.
export const ATOLYE_TASLAGI_GORUNUMLERI = ['satis', 'onay-bekliyor', 'satis-deneme'] as const;
export const atolyeTaslagiSemasi = z.object({
  id: z.number().int(),
  teklifId: z.number().int(),
  teklifNo: z.string(),
  firmaAd: z.string().nullable(),
  paraBirimi: z.string(),
  gorunum: z.enum(ATOLYE_TASLAGI_GORUNUMLERI),
  kalemler: z.array(z.object({ tanim: z.string(), adet: ondalikMetinSemasi })),
  termin: tarihSemasi.nullable(),
  gecerlilik: tarihSemasi.nullable(),
  // Fiyat görmeyene null: kâr ve sürümün iskonto sonrası tutarı.
  karOrani: tutar,
  tutar,
  olusturan: z.string().nullable(),
  olusturma: zamanSemasi,
});
export const atolyeTaslaklariCevabi = z.object({ taslaklar: z.array(atolyeTaslagiSemasi) });

export const PLAN_TASLAGI_TURLERI = ['deneme', 'satis'] as const;
// Görünüm okuma anında çıkar: geçerliliği geçen satış taslağı plandan kalkmış "satış denemesi"dir (49); yerine yenisi gelen "kalktı".
export const PLAN_TASLAGI_GORUNUMLERI = ['deneme', 'satis', 'onay-bekliyor', 'satis-deneme', 'kalkti'] as const;
export const planTaslagiSemasi = z.object({
  id: z.number().int(),
  teklifId: z.number().int(),
  surumNo: z.number().int().nullable(),
  tur: z.enum(PLAN_TASLAGI_TURLERI),
  gorunum: z.enum(PLAN_TASLAGI_GORUNUMLERI),
  planSurumu: z.string().nullable(),
  gecerlilik: tarihSemasi.nullable(),
  istenenTermin: tarihSemasi.nullable(),
  yerlesim: z.enum(TERMIN_YERLESIMLERI),
  baslangic: tarihSemasi.nullable(),
  planTermini: tarihSemasi.nullable(),
  termin: tarihSemasi.nullable(),
  karOrani: tutar,
  maliyetToplami: tutar,
  kayanSayisi: z.number().int(),
  gecikenSayisi: z.number().int(),
  onayGerekli: z.boolean(),
  onaylayan: z.string().nullable(),
  onayAni: zamanSemasi.nullable(),
  olusturan: z.string().nullable(),
  olusturma: zamanSemasi,
});
export const planTaslaklariCevabi = z.object({ taslaklar: z.array(planTaslagiSemasi) });

export type TerminYerlesimi = (typeof TERMIN_YERLESIMLERI)[number];
export type PlanTaslagiVerisi = z.output<typeof planTaslagiGovdesi>;
export type TerminDenemesiSuzgeci = z.output<typeof terminDenemesiSorgusu>;
export type DenemeTaslagiVerisi = z.output<typeof denemeTaslagiGovdesi>;
export type MaliyetKalemi = z.output<typeof maliyetKalemiSemasi>;
export type TerminDenemesiKalemi = z.output<typeof terminDenemesiKalemiSemasi>;
export type KayanSiparis = z.output<typeof kayanSiparisSemasi>;
export type TerminDenemesiCevabi = z.output<typeof terminDenemesiCevabi>;
export type PlanTaslagiTuru = (typeof PLAN_TASLAGI_TURLERI)[number];
export type PlanTaslagiGorunumu = (typeof PLAN_TASLAGI_GORUNUMLERI)[number];
export type PlanTaslagi = z.output<typeof planTaslagiSemasi>;
export type PlanTaslaklariCevabi = z.output<typeof planTaslaklariCevabi>;
export type PlanBloguTuru = (typeof PLAN_BLOGU_TURLERI)[number];
export type PlanBlogu = z.output<typeof planBloguSemasi>;
export type PlanSeridi = z.output<typeof planSeridiSemasi>;
export type AdetCarpani = (typeof ADET_CARPANLARI)[number];
export type AdetDenemesiSuzgeci = z.output<typeof adetDenemesiSorgusu>;
export type AdetDenemesiSatiri = z.output<typeof adetDenemesiSatiriSemasi>;
export type AdetDenemesiCevabi = z.output<typeof adetDenemesiCevabi>;
export type AtolyeTaslagi = z.output<typeof atolyeTaslagiSemasi>;
export type AtolyeTaslaklariCevabi = z.output<typeof atolyeTaslaklariCevabi>;

// Ana sayfa özeti (kullanıcı kararı 76 a, 22.10.2026): sayılar sunucuda, tesis gününe göre; fiyat taşımaz, okuyan herkese aynıdır.
// Açık teklif sonuçlanmamış (reddedilmemiş, siparişe dönmemiş) tekliftir. Termin sipariş başlığının terminidir; yalnız onaylı
// (kapanmamış, iptal edilmemiş) sipariş sayılır. Aylık seri son 6 ay, ayı sipariş tarihinden; onaylanmış ya da kapanmış sipariş.
export const SIPARIS_OZETI_AY = 6;
export const YAKLASAN_TERMIN_GUN = 7;
export const siparisOzetiCevabi = z.object({
  acikTeklif: z.number().int().nonnegative(),
  yaklasanTermin: z.number().int().nonnegative(),
  gecikenSiparis: z.number().int().nonnegative(),
  aylik: z.array(z.object({ ay: z.string().regex(/^\d{4}-\d{2}$/), sayi: z.number().int().nonnegative() })),
});
export type SiparisOzetiCevabi = z.output<typeof siparisOzetiCevabi>;

// Yönetim panosu (kart 1773): açık (onaylı) siparişlerin termine kalan güne göre dağılımı; tesis gününe göre, fiyat taşımaz.
// Aralıklar sabit ve sıralıdır; boş aralık da sıfırla gelir (sayım gerçek sıfırdır, uydurma değil).
export const TERMIN_ARALIKLARI = ['gecikmis', '0-3', '4-7', '8-14', '15+'] as const;
export type TerminAraligi = (typeof TERMIN_ARALIKLARI)[number];
export const terminDagilimiCevabi = z.object({
  araliklar: z.array(z.object({ aralik: z.enum(TERMIN_ARALIKLARI), sayi: z.number().int().nonnegative() })),
});
export type TerminDagilimiCevabi = z.output<typeof terminDagilimiCevabi>;

// Teklif formu (3245 d): şablon kütüphanesi ve antetteki firma bilgisi. Form tarayıcıda çizilir, "Yazdır / PDF" ile kaydedilir;
// fiyat ve tutar teklif sürümünden gelir, şablon yalnız metni taşır. Metindeki alanlar ({MUSTERI} gibi) basarken teklifle dolar.
export const TEKLIF_FORMU_DILLERI = ['tr', 'en'] as const;
export const TEKLIF_FORMU_ALANLARI = ['{MUSTERI}', '{YETKILI}', '{TEKLIF_NO}', '{GECERLILIK}', '{TESLIM_GUN}'] as const;
export const TEKLIF_FORMU_SART_EN_COK = 20;
const formMetni = (enCok: number, ad: string) => z.string().trim().max(enCok, `${ad} en çok ${String(enCok)} karakter olabilir.`);
// 3794: formun basılı alanları; her birinin etiketi değişir, alan gizlenir ya da formdan kaldırılır (yalnız görünüm, veri silinmez).
// Değeri bu forma yazılabilenler yalnız metin alanlarıdır; teklif no, tarih, miktar, fiyat, toplam, teslim ve ödeme sürümden gelir.
export const TEKLIF_FORMU_ALAN_ANAHTARLARI = [
  'musteriUnvan', 'musteriAdres', 'musteriVergiDairesi', 'musteriVergiNo', 'musteriIlgili',
  'teklifNo', 'teklifTur', 'teklifSurum', 'teklifTarih', 'teklifGecerlilik', 'teklifKonu', 'teklifPara',
  'sutunKod', 'sutunAciklama', 'sutunMiktar', 'sutunBirim', 'sutunYerlilik', 'sutunBirimFiyat', 'sutunIskontolu', 'sutunTutar',
  'toplamAra', 'toplamIskonto', 'toplamKdvHaric', 'toplamKdv', 'toplamGenel',
  'kosulTeslim', 'kosulTermin', 'kosulOdeme', 'kosulGecerlilik',
  'imzaFirma', 'imzaMusteri',
] as const;
export const TEKLIF_FORMU_DEGERLI_ALANLAR = ['musteriUnvan', 'musteriAdres', 'musteriVergiDairesi', 'musteriVergiNo', 'teklifTur', 'teklifKonu'] as const;
export const TEKLIF_FORMU_ALAN_DURUMLARI = ['gizli', 'kaldirildi'] as const;
// durum yoksa alan basılır; etiket yoksa dilin etiketi, değer yoksa kayıttaki değer basılır.
export const teklifFormuAlanAyariSemasi = z.object({
  durum: z.enum(TEKLIF_FORMU_ALAN_DURUMLARI).optional(),
  etiket: formMetni(60, 'Alan etiketi').min(1, 'Alan etiketi boş olamaz.').optional(),
  deger: formMetni(400, 'Alan değeri').min(1, 'Alan değeri boş olamaz.').optional(),
}).strict();
const DEGERLI = new Set<string>(TEKLIF_FORMU_DEGERLI_ALANLAR);
export const teklifFormuAlanlarSemasi = z.partialRecord(z.enum(TEKLIF_FORMU_ALAN_ANAHTARLARI), teklifFormuAlanAyariSemasi)
  .superRefine((alanlar, c) => {
    for (const [anahtar, ayar] of Object.entries(alanlar)) {
      if (ayar?.deger !== undefined && !DEGERLI.has(anahtar)) c.addIssue({ code: 'custom', path: [anahtar, 'deger'], message: 'Bu alanın değeri tekliften gelir; formda değişmez.' });
    }
  });
export const teklifFormuIcerikSemasi = z.object({
  baslik: z.string().trim().min(1, 'Form başlığı boş olamaz.').max(80, 'Form başlığı en çok 80 karakter olabilir.'),
  giris: formMetni(1000, 'Giriş metni'),
  sartlar: z.array(z.string().trim().min(1, 'Şart boş olamaz.').max(300, 'Şart en çok 300 karakter olabilir.'))
    .max(TEKLIF_FORMU_SART_EN_COK, `En çok ${String(TEKLIF_FORMU_SART_EN_COK)} şart yazılır.`),
  imza1: formMetni(60, 'İmza başlığı'),
  imza2: formMetni(60, 'İmza başlığı'),
  alt: formMetni(200, 'Alt bilgi'),
  // Kalite sisteminin doküman kontrol kutusu (antetin sağı); hepsi boşsa basılmaz. Eski şablonlarda yoktur.
  belge: z.object({
    no: formMetni(40, 'Doküman no'), yayin: formMetni(40, 'Yayın tarihi'), revTarihi: formMetni(40, 'Revizyon tarihi'), revNo: formMetni(20, 'Revizyon no'),
  }).optional(),
  // 4422: EkoTiger düzeninde antetin solundaki gizlilik derecesi ve alt bilgideki uyarı; boşsa dilin varsayılanı (TASNİF DIŞI, KONTROLSÜZ KOPYA).
  gizlilik: formMetni(40, 'Gizlilik derecesi').optional(),
  uyari: formMetni(60, 'Alt uyarı').optional(),
  alanlar: teklifFormuAlanlarSemasi.optional(),
});
const degersizIcerik = (i: { alanlar?: Partial<Record<string, { deger?: string | undefined } | undefined>> | undefined }) =>
  Object.values(i.alanlar ?? {}).every((a) => a?.deger === undefined);
const SABLONDA_DEGER_YOK = 'Şablonda alan değeri yazılmaz; değer teklifin kendi formunda yazılır.';
export const teklifFormuKurumSemasi = z.object({
  unvan: formMetni(200, 'Ünvan'),
  adres: formMetni(400, 'Adres'),
  telefon: formMetni(60, 'Telefon'),
  eposta: formMetni(120, 'E-posta'),
  vergi: formMetni(120, 'Vergi dairesi ve no'),
});
const sablonAdiSemasi = z.string().trim().min(1, 'Şablon adı boş olamaz.').max(80, 'Şablon adı en çok 80 karakter olabilir.');
// 4516 a (M2): sipariş formu teklif formunun şablon kütüphanesini paylaşır; her şablon bir türe aittir, varsayılan tür başına tektir.
export const FORM_TURLERI = ['teklif', 'siparis'] as const;
export type FormTuru = (typeof FORM_TURLERI)[number];
export const teklifFormuSablonuSemasi = z.object({
  id: z.number().int(),
  ad: z.string(),
  dil: z.enum(TEKLIF_FORMU_DILLERI),
  tur: z.enum(FORM_TURLERI),
  varsayilan: z.boolean(),
  icerik: teklifFormuIcerikSemasi,
  surum: surumSemasi,
});
export const teklifFormuCevabi = z.object({
  kurum: teklifFormuKurumSemasi,
  kurumSurum: surumSemasi,
  sablonlar: z.array(teklifFormuSablonuSemasi),
});
export const teklifFormuSablonKaydetGovdesi = z.object({
  ...beklenenSurum,
  ad: sablonAdiSemasi,
  dil: z.enum(TEKLIF_FORMU_DILLERI),
  icerik: teklifFormuIcerikSemasi.refine(degersizIcerik, SABLONDA_DEGER_YOK),
});
export const teklifFormuKurumKaydetGovdesi = z.object({ ...beklenenSurum, kurum: teklifFormuKurumSemasi });
export const teklifFormuSablonKopyalaGovdesi = z.object({ ad: sablonAdiSemasi });
export const teklifFormuVarsayilanGovdesi = z.object({ ...beklenenSurum });
// 3328: teklife özel form metni; şablonla aynı biçim, dili seçilen şablonun dilidir. null: şablon basılır.
export const teklifFormuMetniSemasi = z.object({ dil: z.enum(TEKLIF_FORMU_DILLERI), icerik: teklifFormuIcerikSemasi });
export const teklifFormuMetniGovdesi = z.object({ ...beklenenSurum, metin: teklifFormuMetniSemasi.nullable() });
// Formun verisi: müşteri kutusu firma kartından, toplamlar seçilen sürümden sunucuda hesaplanır. KDV oranı pencerede yazılır;
// pencere sürümün oranıyla (3461; oransız eski sürümde 20) açılır, pencerede değiştirilen oran saklanmaz. İlgili kişi firma kartında yoktur; pencerede elle yazılır, saklanmaz.
export const teklifFormuSorgusu = z.object({
  surumNo: z.coerce.number<number>().int().min(1).max(99),
  kdvOrani: kdvOraniSemasi,
});
export const teklifFormuVerisiCevabi = z.object({
  musteri: z.object({ ad: z.string().nullable(), adres: z.string().nullable(), vergiDairesi: z.string().nullable(), vergiNo: z.string().nullable() }),
  araToplam: ondalikMetinSemasi,
  iskontoTutari: ondalikMetinSemasi,
  kdvHaric: ondalikMetinSemasi,
  kdvOrani: ondalikMetinSemasi,
  kdvTutari: ondalikMetinSemasi,
  genelToplam: ondalikMetinSemasi,
  metin: teklifFormuMetniSemasi.nullable(),
  // Metnin okunduğu teklif sürümü: metin bununla yazılır, arada başkası yazdıysa reddedilir.
  surum: surumSemasi,
  // 4575: "Teklifi veren" ve "Hazırlayan" kutusunda teklifi açan kişi; müşteri referansı teklifin RFQ'sundaki müşteri RFQ numarası (RFQ'suzda null).
  hazirlayan: z.string().nullable(),
  musteriReferansi: z.string().nullable(),
});
// 4516 a (M2): siparişe özel form metni; teklifinkiyle aynı biçim. degisir false: iptal edilen sipariş, form salt okunur basılır.
export const siparisFormuMetniCevabi = z.object({ metin: teklifFormuMetniSemasi.nullable(), surum: surumSemasi, degisir: z.boolean() });
export type SiparisFormuMetniCevabi = z.output<typeof siparisFormuMetniCevabi>;
export type TeklifFormuMetni = z.output<typeof teklifFormuMetniSemasi>;
export type TeklifFormuIcerigi = z.output<typeof teklifFormuIcerikSemasi>;
export type TeklifFormuKurumu = z.output<typeof teklifFormuKurumSemasi>;
export type TeklifFormuSablonu = z.output<typeof teklifFormuSablonuSemasi>;
export type TeklifFormuCevabi = z.output<typeof teklifFormuCevabi>;
export type TeklifFormuSablonKaydetVerisi = z.output<typeof teklifFormuSablonKaydetGovdesi>;
export type TeklifFormuVerisiCevabi = z.output<typeof teklifFormuVerisiCevabi>;
export type TeklifFormuSorgusu = z.output<typeof teklifFormuSorgusu>;
export type TeklifFormuDili = (typeof TEKLIF_FORMU_DILLERI)[number];
export type TeklifFormuAlani = (typeof TEKLIF_FORMU_ALANLARI)[number];
export type TeklifFormuAlanAnahtari = (typeof TEKLIF_FORMU_ALAN_ANAHTARLARI)[number];
export type TeklifFormuDegerliAlan = (typeof TEKLIF_FORMU_DEGERLI_ALANLAR)[number];
export type TeklifFormuAlanAyari = z.output<typeof teklifFormuAlanAyariSemasi>;
export type TeklifFormuAlanlari = z.output<typeof teklifFormuAlanlarSemasi>;

// 3455-3: Excel'den toplu satış siparişi. Her satır bir kalemdir; aynı firma ve müşteri sipariş no'lu satırlar tek siparişte birleşir.
// Hücreler ham metin gelir; sunucu satır satır denetler ve hatayı satıra yazar (gövde şeması yalnız boyutu sınar). Sipariş taslak
// girer (3455-S4 a); onaylanınca emir, ayırma ve satın alma açılır. Yalnız yönetici (3455-S2 a).
export const TOPLU_SIPARIS_ALANLARI = ['siparisNo', 'firma', 'siparisTarihi', 'termin', 'malzeme', 'miktar', 'birimFiyat', 'karsilama', 'paraBirimi', 'kdvOrani'] as const;
export type TopluSiparisAlani = (typeof TOPLU_SIPARIS_ALANLARI)[number];
const hucre = z.string().max(200, 'En çok 200 karakter.').nullable();
export const topluSiparisSatiri = z.object({
  sira: z.number().int().min(1).max(1_000_000),
  siparisNo: hucre, firma: hucre, siparisTarihi: hucre, termin: hucre, malzeme: hucre, miktar: hucre, birimFiyat: hucre, karsilama: hucre,
  paraBirimi: hucre, kdvOrani: hucre,
  // 3455-logo c: gönderim değil işarettir; siparişin bir satırında işaretliyse sipariş "Logo'ya bağlanacak" olur.
  logo: z.boolean(),
}).strict();
const topluSatirlar = z.array(topluSiparisSatiri).min(1, 'En az bir satır girin.').max(TOPLU_EN_COK_SATIR, `En çok ${TOPLU_EN_COK_SATIR} satır; dosyayı bölün.`);
export const topluSiparisDenetleGovdesi = z.object({ satirlar: topluSatirlar }).strict();
export const topluSiparisYukleGovdesi = z.object({
  dosyaAdi: z.string().trim().min(1, 'Dosya adı zorunlu.').max(120, 'En çok 120 karakter.'),
  satirlar: topluSatirlar,
}).strict();
export const topluSiparisSatirDenetimi = z.object({
  sira: z.number().int(),
  firma: z.object({ id: z.number().int(), kod: z.string(), ad: z.string() }).nullable(),
  malzeme: z.object({ no: z.number().int(), kod: z.string(), ad: z.string() }).nullable(),
  // Birleştiği siparişin anahtarı (firma kodu ve müşteri sipariş no); firma bulunamadıysa null.
  grup: z.string().nullable(),
  hatalar: z.array(z.object({ alan: z.enum(TOPLU_SIPARIS_ALANLARI), ileti: z.string() })),
});
export const topluSiparisDenetleCevabi = z.object({
  satirlar: z.array(topluSiparisSatirDenetimi),
  siparisSayisi: z.number().int(),
  hataliSatir: z.number().int(),
});
// Denetim tutmazsa hiçbir şey yazılmaz: siparişler null, denetim satırlarla döner.
export const topluSiparisYukleCevabi = z.object({
  siparisler: z.array(z.object({ id: z.number().int(), no: z.string(), musteriSiparisNo: z.string() })).nullable(),
  denetim: topluSiparisDenetleCevabi.nullable(),
});
export type TopluSiparisSatiri = z.output<typeof topluSiparisSatiri>;
export type TopluSiparisDenetleCevabi = z.output<typeof topluSiparisDenetleCevabi>;
export type TopluSiparisYukleCevabi = z.output<typeof topluSiparisYukleCevabi>;
export type TopluSiparisSatirDenetimi = z.output<typeof topluSiparisSatirDenetimi>;

// 3996 a: sipariş birimi tanımı (Sistem Ayarları > Siparişler). 1 birim = katsayı kadar temel birim; temel birim malzeme birim listesindendir.
// Kalemde kullanılmış birimin katsayısı ve temel birimi değişmez (pasife alınır, yenisi açılır); adı değişebilir.
const KATSAYI = /^\d{1,8}(\.\d{1,6})?$/;
export const katsayiSemasi = z.string().trim().regex(KATSAYI, 'Katsayı en çok altı ondalıklı bir sayı olmalı (örnek: 10).')
  .refine((v) => /[1-9]/.test(v), 'Katsayı sıfırdan büyük olmalı.');
const birimAdiSemasi = z.string().trim().min(1, 'Birim adı zorunlu.').max(40, 'En çok 40 karakter.');
export const siparisBirimiSemasi = z.object({
  id: z.number().int(),
  ad: z.string(),
  katsayi: ondalikMetinSemasi,
  temelBirim: z.string(),
  aktif: z.boolean(),
  // Bu birimle girilmiş kalem sayısı; sıfırdan büyükse katsayı ve temel birim değişmez.
  kalemSayisi: z.number().int(),
  surum: surumSemasi,
  iz: kayitIziSemasi.optional(),
});
export type SiparisBirimi = z.output<typeof siparisBirimiSemasi>;
export const siparisBirimleriCevabi = z.object({ birimler: z.array(siparisBirimiSemasi), temelBirimler: z.array(z.string()) });
export type SiparisBirimleriCevabi = z.output<typeof siparisBirimleriCevabi>;
export const siparisBirimiEkleGovdesi = z.object({ ad: birimAdiSemasi, katsayi: katsayiSemasi, temelBirim: z.string().trim().min(1, 'Temel birim zorunlu.') }).strict();
export type SiparisBirimiEkleGovdesi = z.input<typeof siparisBirimiEkleGovdesi>;
export type SiparisBirimiEkleVerisi = z.output<typeof siparisBirimiEkleGovdesi>;
export const siparisBirimiGuncelleGovdesi = z.object({
  ad: birimAdiSemasi, katsayi: katsayiSemasi, temelBirim: z.string().trim().min(1, 'Temel birim zorunlu.'), aktif: z.boolean(), ...beklenenSurum,
}).strict();
export type SiparisBirimiGuncelleGovdesi = z.input<typeof siparisBirimiGuncelleGovdesi>;
export type SiparisBirimiGuncelleVerisi = z.output<typeof siparisBirimiGuncelleGovdesi>;

// 4341: satış teklifi ve siparişinde seçilen ödeme çeşitleri (peşin, vadeli ...) ve ödeme yöntemleri (çek, havale ...);
// Sistem Ayarları > Siparişler'de tanımlanır. Kayıtta seçim metin olarak saklanır (3400 a); seçenek değişse de eski metin kalır.
export const ODEME_SECENEGI_TURLERI = ['cesit', 'yontem'] as const;
export type OdemeSecenegiTuru = (typeof ODEME_SECENEGI_TURLERI)[number];

const adSemasi = z.string().trim().min(1, 'Ad zorunlu.').max(60, 'En çok 60 karakter.');

export const odemeSecenegiSemasi = z.object({
  id: z.number().int(),
  tur: z.enum(ODEME_SECENEGI_TURLERI),
  ad: adSemasi,
  // Yalnız çeşitte: vadeli çeşitte süre (gün ya da ay) sorulur, metin "<ad> 30 gün vadeli" olur.
  vadeli: z.boolean(),
  aktif: z.boolean(),
  sira: z.number().int(),
  surum: surumSemasi,
  iz: kayitIziSemasi.optional(),
});
export type OdemeSecenegi = z.output<typeof odemeSecenegiSemasi>;

export const odemeSecenekleriCevabi = z.object({ secenekler: z.array(odemeSecenegiSemasi) });
export type OdemeSecenekleriCevabi = z.output<typeof odemeSecenekleriCevabi>;

export const odemeSecenegiEkleGovdesi = z.object({ tur: z.enum(ODEME_SECENEGI_TURLERI), ad: adSemasi, vadeli: z.boolean() }).strict();
export type OdemeSecenegiEkleGovdesi = z.input<typeof odemeSecenegiEkleGovdesi>;
export type OdemeSecenegiEkleVerisi = z.output<typeof odemeSecenegiEkleGovdesi>;

export const odemeSecenegiGuncelleGovdesi = z.object({ ad: adSemasi, vadeli: z.boolean(), aktif: z.boolean(), ...beklenenSurum }).strict();
export type OdemeSecenegiGuncelleGovdesi = z.input<typeof odemeSecenegiGuncelleGovdesi>;
export type OdemeSecenegiGuncelleVerisi = z.output<typeof odemeSecenegiGuncelleGovdesi>;
