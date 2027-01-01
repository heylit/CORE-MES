import { z } from 'zod';
import { KAPANIS_MADDELERI } from '../finans-motor/kapanis.ts';
import { kayitIziSemasi } from '../kayit-izi.ts';
import { listeCevapSemasi, sayfaSorguAlanlari } from '../liste.ts';
import { beklenenSurum, surumSemasi } from '../surum.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';
import { FAIZ_TURLERI as FAIZ_TURLERI_DEGER } from './finansman.ts';

const mantiksal = z.enum(['true', 'false']).optional().transform((d) => (d === undefined ? undefined : d === 'true'));

export const kimlikParametresi = z.object({ id: z.coerce.number<number>().int().positive() });


// =====================================================================
// Finans para kayıtları (ikinci teslim). Para ve kur cevapta metindir (numeric); istekte sayıdır.
// =====================================================================

export const GELIR_KATEGORILERI = ['urun_satisi', 'hizmet_geliri', 'diger_gelir', 'kur_farki_geliri', 'alis_iadesi'] as const;
export const GIDER_KATEGORILERI = ['mal_alimi', 'personel', 'sgk_stopaj', 'kira', 'enerji', 'lojistik', 'pazarlama', 'faiz', 'diger_gider', 'kdv_vergi', 'kredi_anapara', 'kur_farki_gideri', 'satis_iadesi'] as const;
// 260 a: iade faturası asıl faturanın ters yönündedir; satış iadesi gider, alış iadesi gelir kategorisidir ve yalnız iade türünde kullanılır.
// 4947 madde 22: gider belgesinin yıllık bütçedeki kalemi. KDV ödemesi ve kredi anaparası gider olmadığı için bütçeye girmez.
export const BUTCE_GIDER_KALEMLERI = ['uretim_maliyeti', 'personel', 'egitim', 'bakim_kalibrasyon', 'genel_yonetim', 'yatirim'] as const;
export type ButceGiderKalemi = (typeof BUTCE_GIDER_KALEMLERI)[number];
// Alım, personel dışındaki gider kalemleriyle kıyaslanır: personel dahil toplam, alımı gören herkese maaş toplamını verirdi.
export const ALIM_KALEMLERI = ['uretim_maliyeti', 'egitim', 'bakim_kalibrasyon', 'genel_yonetim', 'yatirim'] as const satisfies readonly ButceGiderKalemi[];
export type AlimKalemi = (typeof ALIM_KALEMLERI)[number];
export const BUTCE_DISI_KATEGORILER = ['kdv_vergi', 'kredi_anapara'] as const;
export const IADE_KATEGORILERI = ['satis_iadesi', 'alis_iadesi'] as const;
export const FATURASIZ_KATEGORILER = ['personel', 'sgk_stopaj', 'kdv_vergi', 'faiz', 'kredi_anapara'] as const;
export const KATEGORILER = [...GELIR_KATEGORILERI, ...GIDER_KATEGORILERI] as const;
export const YONLER = ['gelir', 'gider'] as const;
export const BELGE_TURLERI = ['fatura', 'faturasiz', 'acilis', 'iade'] as const;
export const BELGE_DURUMLARI = ['acik', 'kapandi', 'iptal'] as const;
export const NAKIT_YONTEMLERI = ['nakit', 'banka', 'kredi_karti'] as const;
export const ODEME_YONTEMLERI = ['nakit', 'banka', 'kredi_karti', 'cek', 'senet', 'ciro'] as const;
export const HESAP_TURLERI = ['kasa', 'banka', 'kredi_karti'] as const;
export const CEK_TURLERI = ['cek', 'senet'] as const;
export const CEK_YONLERI = ['alinan', 'verilen'] as const;
export const CEK_DURUMLARI = ['portfoy', 'tahsilde', 'tahsil', 'ciro', 'karsiliksiz', 'bekliyor', 'odendi', 'iptal'] as const;
export const SEKTORLER = ['genel', 'uretim', 'ticaret', 'hizmet', 'insaat'] as const;
export const BUTCE_KALEMLERI = ['mal_alimi', 'personel', 'sgk_stopaj', 'kira', 'enerji', 'lojistik', 'pazarlama', 'faiz', 'diger_gider', 'kur_farki_gideri', 'satis_hedefi'] as const;
export const KAYNAKLAR = ['elle', 'logo'] as const;
export const LOGO_ESLEME_DURUMLARI = ['eslesmedi', 'eslesti', 'farkli'] as const;
export const TOPLU_AKTARIM_SINIRI = 1000;

const ondalik = (basamak: number, ileti: string) => (v: number) => Math.abs(v * 10 ** basamak - Math.round(v * 10 ** basamak)) < 1e-6 || ileti;
// Para iki ondalık, kur altı ondalık; veritabanına metin olarak gider (kayan nokta yuvarlaması saklanmaz).
export const tutarSemasi = z.number().positive('Tutar sıfırdan büyük olmalı.').max(1e13, 'Tutar çok büyük.')
  .refine((v) => ondalik(2, '')(v) === true, 'Tutar en çok iki ondalık olabilir.').transform((v) => v.toFixed(2));
export const isaretliTutarSemasi = z.number().min(-1e13).max(1e13)
  .refine((v) => ondalik(2, '')(v) === true, 'Tutar en çok iki ondalık olabilir.').transform((v) => v.toFixed(2));
export const negatifOlmayanTutar = z.number().min(0).max(1e13)
  .refine((v) => ondalik(2, '')(v) === true, 'Tutar en çok iki ondalık olabilir.').transform((v) => v.toFixed(2));
export const kurSemasi = z.number().positive('Kur sıfırdan büyük olmalı.').max(1e7)
  .refine((v) => ondalik(6, '')(v) === true, 'Kur en çok altı ondalık olabilir.').transform((v) => v.toFixed(6));
export const caprazKurSemasi = z.number().positive('Kur sıfırdan büyük olmalı.').max(1e7)
  .refine((v) => ondalik(8, '')(v) === true, 'Kur en çok sekiz ondalık olabilir.').transform((v) => v.toFixed(8));
export const oranSemasi = z.number().min(0, 'KDV oranı 0 ile 100 arasındadır.').max(100, 'KDV oranı 0 ile 100 arasındadır.')
  .refine((v) => ondalik(2, '')(v) === true, 'Oran en çok iki ondalık olabilir.').transform((v) => v.toFixed(2));
export const paraBirimiSemasi = z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, 'Para birimi üç harfli koddur (TRY gibi).');
const kimlikSayisi = z.number().int().positive();
const metin = (azami: number) => z.string().trim().max(azami, `En çok ${azami} karakter.`).nullish()
  .transform((m) => (m === undefined || m === null || m === '' ? null : m));
const numerik = z.string();
// Dövizli kayıtta kur verilmezse sunucu o güne kadar girilmiş son kuru alır, yoksa reddeder; varsayılan 1 dövizi TL sayardı.
const kurBos = kurSemasi.nullish().transform((v) => v ?? null);
// 3673: eşiği aşan komut onaylı talebin kimliğiyle gelir; kimlik komutun özetine bağlıdır, başka komutta kullanılamaz.
export const onayKimligi = { onayId: kimlikSayisi.nullish().transform((v) => v ?? null) };
// Belge ve ödeme iptali (kart 5317, satır 8): nedensiz iptal edilmez. Kural uçta ve onay talebinde aranır; daha önce onaya gitmiş nedensiz talep yine uygulanır.
export const iptalGovdesi = z.object({
  ...beklenenSurum, ...onayKimligi,
  neden: z.string({ error: 'İptal nedeni yazın.' }).trim().min(3, 'İptal nedeni en az 3 karakter.').max(300, 'İptal nedeni en çok 300 karakter.'),
});
export const onayliSurumGovdesi = z.object({ ...beklenenSurum, ...onayKimligi });
export const onayliBosGovdesi = z.object({ ...onayKimligi });

// Sunucunun sorduğu, kişinin "yine de kaydet" ile geçtiği uyarılar. Onaylanmayan uyarı kaydı durdurur ve hata ayrıntısında (`uyarilar`) döner.
// Anahtar neyin görüldüğünü taşır (benzer belgenin kimliği, kayıtlı kurun değeri): arada başka bir ikiz girerse yeniden sorulur.
export interface KayitUyarisi { anahtar: string; ileti: string }
const uyariOnayi = { onaylananUyarilar: z.array(z.string().min(1).max(60)).max(10).optional() };

// ---- Belge ----
const tevkifat = { tevkifatPay: z.number().int().min(1).max(100).nullish().transform((v) => v ?? null), tevkifatPayda: z.number().int().min(1).max(100).nullish().transform((v) => v ?? null) };
// Alan gelmezse düzeltmede eski değer durur, eklemede boş kalır; `null` boşaltır.
const butceAlanlari = { butceBirimNo: kimlikSayisi.nullish(), butceKalemi: z.enum(BUTCE_GIDER_KALEMLERI).nullish() };
const butceDegerleri = { butceBirimNo: z.number().int().nullable(), butceKalemi: z.enum(BUTCE_GIDER_KALEMLERI).nullable() };
export const belgeAlanlari = z.object({
  yon: z.enum(YONLER),
  tur: z.enum(BELGE_TURLERI).prefault('fatura'),
  kategori: z.enum(KATEGORILER),
  firmaId: kimlikSayisi.nullish().transform((v) => v ?? null),
  belgeNo: metin(16),
  aciklama: metin(500),
  belgeTarihi: tarihSemasi,
  vade: tarihSemasi,
  paraBirimi: paraBirimiSemasi.prefault('TRY'),
  kur: kurBos,
  tutar: tutarSemasi,
  kdvOrani: oranSemasi,
  ...tevkifat,
  ...butceAlanlari,
});
export const pesinOdemeSemasi = z.object({ yontem: z.enum(NAKIT_YONTEMLERI), hesapId: kimlikSayisi, tarih: tarihSemasi });
export const cekBilgisiSemasi = z.object({ tur: z.enum(CEK_TURLERI), banka: metin(100), seriNo: metin(40), vade: tarihSemasi });
export const belgeEkleGovdesi = belgeAlanlari.extend({
  duzenliOdemeId: kimlikSayisi.nullish().transform((v) => v ?? null),
  // 260 a: satış faturasının siparişi ve sevki; iade faturasının asıl faturası (iade siparişi ve sevki asıldan alır).
  siparisId: kimlikSayisi.nullish().transform((v) => v ?? null),
  sevkiyatIsiId: kimlikSayisi.nullish().transform((v) => v ?? null),
  // 4720: firmanın depodan aldığı ürünün sevk kalemi (işi yoktur); sevkiyatIsiId ile birlikte verilmez.
  sevkKalemiId: kimlikSayisi.nullish().transform((v) => v ?? null),
  iadeBelgeId: kimlikSayisi.nullish().transform((v) => v ?? null),
  pesin: pesinOdemeSemasi.nullish().transform((v) => v ?? null),
  cek: cekBilgisiSemasi.nullish().transform((v) => v ?? null),
  ...onayKimligi,
  ...uyariOnayi,
});
export type BelgeEkleGovdesi = z.input<typeof belgeEkleGovdesi>;
export const belgeDuzeltGovdesi = belgeAlanlari.omit({ yon: true, tur: true }).extend({ ...beklenenSurum, ...uyariOnayi });
export type BelgeDuzeltGovdesi = z.input<typeof belgeDuzeltGovdesi>;

export const belgeSemasi = z.object({
  id: z.number().int(), yon: z.enum(YONLER), tur: z.enum(BELGE_TURLERI), kategori: z.enum(KATEGORILER), firmaId: z.number().int().nullable(),
  belgeNo: z.string().nullable(), aciklama: z.string().nullable(), belgeTarihi: tarihSemasi, vade: tarihSemasi,
  paraBirimi: z.string(), kur: numerik, tutar: numerik, kdvOrani: numerik, tevkifatPay: z.number().int().nullable(), tevkifatPayda: z.number().int().nullable(),
  kdvTutari: numerik, tevkifatTutari: numerik, toplam: numerik, toplamTl: numerik, kapanan: numerik, kalan: numerik,
  durum: z.enum(BELGE_DURUMLARI), kaynak: z.enum(KAYNAKLAR), logoKayitNo: z.number().int().nullable(), logoEsleme: z.enum(LOGO_ESLEME_DURUMLARI).nullable(),
  duzenliOdemeId: z.number().int().nullable(), iptalNedeni: z.string().nullable(),
  siparisId: z.number().int().nullable(), sevkiyatIsiId: z.number().int().nullable(), sevkKalemiId: z.number().int().nullable(), iadeBelgeId: z.number().int().nullable(),
  satinAlmaSiparisi: z.object({ talepId: z.string(), teklifId: z.string() }).nullable(), ...butceDegerleri, olusturma: zamanSemasi, surum: surumSemasi,
  iz: kayitIziSemasi.optional(),
});
export type Belge = z.output<typeof belgeSemasi>;
export const belgeCevabi = z.object({ belge: belgeSemasi });
export type BelgeCevabi = z.output<typeof belgeCevabi>;

// ---- Ödeme ve dağıtım ----
export const dagitimSatiri = z.object({ belgeId: kimlikSayisi, belgeTutari: tutarSemasi, caprazKur: caprazKurSemasi.nullish().transform((v) => v ?? null) });
export const dagitimlarSemasi = z.array(dagitimSatiri).max(200, 'Tek seferde en çok 200 belgeye dağıtılır.').prefault([]);
export const odemeEkleGovdesi = z.object({
  yon: z.enum(YONLER), firmaId: kimlikSayisi.nullish().transform((v) => v ?? null), tarih: tarihSemasi,
  yontem: z.enum(NAKIT_YONTEMLERI), hesapId: kimlikSayisi, paraBirimi: paraBirimiSemasi.prefault('TRY'), kur: kurBos,
  tutar: tutarSemasi, aciklama: metin(500), dagitimlar: dagitimlarSemasi, ...onayKimligi, ...uyariOnayi,
});
export type OdemeEkleGovdesi = z.input<typeof odemeEkleGovdesi>;
export const dagitGovdesi = z.object({ tarih: tarihSemasi, dagitimlar: z.array(dagitimSatiri).min(1).max(200) });
export const odemeSemasi = z.object({
  id: z.number().int(), yon: z.enum(YONLER), firmaId: z.number().int().nullable(), tarih: tarihSemasi, yontem: z.enum(ODEME_YONTEMLERI),
  hesapId: z.number().int().nullable(), cekId: z.number().int().nullable(), paraBirimi: z.string(), kur: numerik, tutar: numerik, tutarTl: numerik,
  dagitilan: numerik, kalan: numerik, aciklama: z.string().nullable(), kaynak: z.enum(KAYNAKLAR), iptal: z.boolean(), iptalNedeni: z.string().nullable(),
  olusturma: zamanSemasi, surum: surumSemasi,
  iz: kayitIziSemasi.optional(),
});
export type Odeme = z.output<typeof odemeSemasi>;
export const odemeCevabi = z.object({ odeme: odemeSemasi });
export const dagilimSemasi = z.object({
  id: z.number().int(), odemeId: z.number().int(), belgeId: z.number().int(), belgeTutari: numerik, odemeTutari: numerik,
  caprazKur: numerik, kurFarkiTl: numerik, tarih: tarihSemasi, iptal: z.boolean(),
});

// ---- Mahsup ----
export const mahsupEkleGovdesi = z.object({
  firmaId: kimlikSayisi, satisBelgeId: kimlikSayisi, alisBelgeId: kimlikSayisi, satisTutari: tutarSemasi,
  alisTutari: tutarSemasi.nullish().transform((v) => v ?? null), tarih: tarihSemasi,
});
export const mahsupSemasi = z.object({
  id: z.number().int(), firmaId: z.number().int(), satisBelgeId: z.number().int(), alisBelgeId: z.number().int(),
  satisTutari: numerik, alisTutari: numerik, caprazKur: numerik.nullable(), tarih: tarihSemasi, iptal: z.boolean(), surum: surumSemasi,
});
export const mahsupCevabi = z.object({ mahsup: mahsupSemasi });

// ---- Çek ve senet ----
export const cekEkleGovdesi = z.object({
  yon: z.enum(CEK_YONLERI), tur: z.enum(CEK_TURLERI), firmaId: kimlikSayisi, banka: metin(100), seriNo: metin(40),
  duzenlemeTarihi: tarihSemasi, vade: tarihSemasi, paraBirimi: paraBirimiSemasi.prefault('TRY'), kur: kurBos, tutar: tutarSemasi,
  dagitimlar: dagitimlarSemasi, ...onayKimligi, ...uyariOnayi,
});
export type CekEkleGovdesi = z.input<typeof cekEkleGovdesi>;
export const cekDuzeltGovdesi = z.object({ ...beklenenSurum, banka: metin(100), seriNo: metin(40), vade: tarihSemasi });
export const cekSonucGovdesi = z.object({ ...beklenenSurum, hesapId: kimlikSayisi, tarih: tarihSemasi, ...onayKimligi });
export const cekTarihGovdesi = z.object({ ...beklenenSurum, tarih: tarihSemasi });
export const ciroGovdesi = z.object({ ...beklenenSurum, firmaId: kimlikSayisi, tarih: tarihSemasi, dagitimlar: dagitimlarSemasi, ...onayKimligi });
export const cekSemasi = z.object({
  id: z.number().int(), yon: z.enum(CEK_YONLERI), tur: z.enum(CEK_TURLERI), firmaId: z.number().int(), banka: z.string().nullable(), seriNo: z.string().nullable(),
  duzenlemeTarihi: tarihSemasi, vade: tarihSemasi, paraBirimi: z.string(), kur: numerik, tutar: numerik, tutarTl: numerik,
  durum: z.enum(CEK_DURUMLARI), sonucTarihi: tarihSemasi.nullable(), sonucHesapId: z.number().int().nullable(),
  odemeId: z.number().int().nullable(), ciroOdemeId: z.number().int().nullable(), surum: surumSemasi,
  iz: kayitIziSemasi.optional(),
});
export type Cek = z.output<typeof cekSemasi>;
export const cekCevabi = z.object({ cek: cekSemasi });

// ---- Hesap, virman, eşitleme ----
export const hesapEkleGovdesi = z.object({
  ad: z.string().trim().min(1, 'Hesap adı boş olamaz.').max(100), tur: z.enum(HESAP_TURLERI), paraBirimi: paraBirimiSemasi.prefault('TRY'),
  acilisBakiyesi: isaretliTutarSemasi.prefault(0), acilisTarihi: tarihSemasi, bankaAdi: metin(100), logoKodu: metin(40),
});
export const hesapGuncelleGovdesi = hesapEkleGovdesi.extend(beklenenSurum);
export const hesapSemasi = z.object({
  id: z.number().int(), ad: z.string(), tur: z.enum(HESAP_TURLERI), paraBirimi: z.string(), acilisBakiyesi: numerik, acilisTarihi: tarihSemasi,
  bankaAdi: z.string().nullable(), logoKodu: z.string().nullable(), aktif: z.boolean(), bakiye: numerik, surum: surumSemasi,
  iz: kayitIziSemasi.optional(),
});
export const hesapCevabi = z.object({ hesap: hesapSemasi });
// 3673: eşitleme gerekçelidir (üç ile 300 karakter) ve eşiği aşarsa ikinci kişinin onayını ister.
export const esitleGovdesi = z.object({
  tarih: tarihSemasi, gercekBakiye: isaretliTutarSemasi,
  neden: z.string().trim().min(3, 'Eşitleme nedenini yazın (en az 3 karakter).').max(300, 'En çok 300 karakter.'), ...onayKimligi,
});
export const esitlemeSemasi = z.object({ id: z.number().int(), hesapId: z.number().int(), tarih: tarihSemasi, gercekBakiye: numerik, fark: numerik, neden: z.string().nullish().transform((v) => v ?? null), olusturma: zamanSemasi });
export const virmanEkleGovdesi = z.object({ kaynakHesapId: kimlikSayisi, hedefHesapId: kimlikSayisi, tarih: tarihSemasi, tutar: tutarSemasi, aciklama: metin(300) });
export const virmanSemasi = z.object({
  id: z.number().int(), kaynakHesapId: z.number().int(), hedefHesapId: z.number().int(), tarih: tarihSemasi, tutar: numerik,
  aciklama: z.string().nullable(), iptal: z.boolean(), surum: surumSemasi,
});

// ---- Kur, KDV oranı, düzenli ödeme, bütçe ----
export const kurSatiri = z.object({ paraBirimi: z.string(), tarih: tarihSemasi, kur: numerik, surum: surumSemasi });
export const kdvOraniEkleGovdesi = z.object({ oran: oranSemasi, gecerlilikBaslangic: tarihSemasi });
// Faiz para birimi başına aylık yüzdedir; yeni oran başlangıç gününden sonrasını etkiler, eskisi silinmez ve değişmez.
const aylikFaizSemasi = z.number().min(0, 'Faiz 0 ile 100 arasındadır.').max(100, 'Faiz 0 ile 100 arasındadır.')
  .refine((v) => ondalik(4, '')(v) === true, 'Faiz en çok dört ondalık olabilir.').transform((v) => v.toFixed(4));
export const faizEkleGovdesi = z.object({ paraBirimi: paraBirimiSemasi, gecerlilikBaslangic: tarihSemasi, aylikYuzde: aylikFaizSemasi });
export const faizSatiri = z.object({ id: z.number().int(), paraBirimi: z.string(), gecerlilikBaslangic: tarihSemasi, aylikYuzde: numerik, olusturma: zamanSemasi });
// Genel gider yük oranı (206 a, 211 a): aylık genel gider TL ve aylık makine saati; saat başı oran sunucuda hesaplanır. Yalnız eklenir.
export const genelGiderOraniEkleGovdesi = z.object({
  gecerlilikBaslangic: tarihSemasi,
  aylikGenelGider: z.number().min(0, 'Genel gider eksi olamaz.').max(1e13, 'Tutar çok büyük.')
    .refine((v) => ondalik(2, '')(v) === true, 'Tutar en çok iki ondalık olabilir.').transform((v) => v.toFixed(2)),
  aylikMakineSaati: z.number().positive('Makine saati sıfırdan büyük olmalı.').max(1e7, 'Makine saati çok büyük.')
    .refine((v) => ondalik(2, '')(v) === true, 'Makine saati en çok iki ondalık olabilir.').transform((v) => v.toFixed(2)),
  amortismanDahil: z.boolean(),
  aciklama: metin(500),
});
export const genelGiderOraniSatiri = z.object({
  id: z.number().int(), gecerlilikBaslangic: tarihSemasi, aylikGenelGider: numerik.nullable(), aylikMakineSaati: numerik, saatBasi: numerik.nullable(),
  amortismanDahil: z.boolean(), aciklama: z.string().nullable(), olusturma: zamanSemasi,
  // 2652 a: dolaylı personeli küçük grup olan satırda aylık tutar ve saat başı gizlidir (null).
  gizli: z.boolean(),
  // 2594 b: belgeden kurulan satırın bileşenleri; elle satırda null.
  kaynak: z.enum(['elle', 'belge']), donemBaslangic: tarihSemasi.nullable(), donemBitis: tarihSemasi.nullable(),
  kira: numerik.nullable(), amortisman: numerik.nullable(), dolayliPersonel: numerik.nullable(), emilmeyenDogrudan: numerik.nullable(), diger: numerik.nullable(),
  projesizSatinAlma: numerik.nullable(), elleEk: numerik.nullable(), eksik: z.array(z.string()).nullable(),
});
// 2594 b, 2621 1/3 b: belgelerden genel gider önerisi; ay verilmezse son tam ay. Bilinmeyen bileşen null (sıfır değil).
const aySemasi = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Ay YYYY-AA biçimindedir.');
export const genelGiderOnerisiSorgusu = z.object({ ay: aySemasi.optional() });
const bilesenDegeri = z.number().nullable();
export const GENEL_GIDER_DISARIDA_NEDENLERI = ['eski_belge', 'oran_bilinmiyor', 'uretime_giden_pay', 'proje_masrafi', 'kategori'] as const;
export const genelGiderOnerisiCevabi = z.object({
  ay: z.string(), donemBaslangic: tarihSemasi, donemBitis: tarihSemasi,
  bilesenler: z.object({ kira: bilesenDegeri, amortisman: bilesenDegeri, dolayliPersonel: bilesenDegeri, emilmeyenDogrudan: bilesenDegeri, diger: bilesenDegeri, projesizSatinAlma: bilesenDegeri }),
  toplam: bilesenDegeri,
  ayrinti: z.object({ digerBelgeler: bilesenDegeri, stokCikisi: bilesenDegeri }),
  disarida: z.array(z.object({ neden: z.enum(GENEL_GIDER_DISARIDA_NEDENLERI), kategori: z.string().nullable(), tutar: z.number(), adet: z.number().int() })),
  eksik: z.array(z.string()), oraniBilinmeyen: z.array(z.string()),
  // 2710 b: tutarı düşürmeyen eksikler (fiyatsız stok çıkışı); kaydı durdurmaz. enAz: uyarısı olan bileşen alt sınırdır.
  uyarilar: z.array(z.string()), enAz: z.array(z.enum(['kira', 'amortisman', 'dolayliPersonel', 'emilmeyenDogrudan', 'diger', 'projesizSatinAlma'])),
  gizli: z.boolean(),
  baskinBelgeler: z.array(z.object({ bilesen: z.enum(['kira', 'diger']), belge: z.string(), tutar: z.number() })),
});
// Belgeden kayıt: tutarlar sunucuda yeniden hesaplanır; istemciden yalnız ay, makine saati, elle ek ve açıklama gelir.
export const genelGiderBelgedenEkleGovdesi = z.object({
  gecerlilikBaslangic: tarihSemasi,
  ay: aySemasi,
  aylikMakineSaati: z.number().positive('Makine saati sıfırdan büyük olmalı.').max(1e7, 'Makine saati çok büyük.')
    .refine((v) => ondalik(2, '')(v) === true, 'Makine saati en çok iki ondalık olabilir.').transform((v) => v.toFixed(2)),
  elleEk: z.number().min(0, 'Elle ek eksi olamaz.').max(1e13, 'Tutar çok büyük.')
    .refine((v) => ondalik(2, '')(v) === true, 'Tutar en çok iki ondalık olabilir.').prefault(0).transform((v) => v.toFixed(2)),
  aciklama: metin(500),
});
// Sabit kıymet yönetim amaçlıdır (Logo'ya gitmez). Kur boşsa sunucu alış gününün kurunu alır; devir tarihi ve birikmiş amortisman birlikte girilir.
export const AMORTISMAN_YONTEMLERI = ['normal', 'azalan'] as const;
const sabitKiymetAlanlari = {
  ad: z.string().trim().min(1, 'Ad boş olamaz.').max(200, 'En çok 200 karakter.'),
  makineKodu: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9._-]{0,23}$/, 'Makine kodu harf, rakam, nokta, alt çizgi ve tireden oluşur (en çok 24).')
    .nullish().or(z.literal('')).transform((v) => (v === undefined || v === null || v === '' ? null : v)),
  paraBirimi: paraBirimiSemasi.prefault('TRY'), bedel: tutarSemasi, kur: kurSemasi.nullish().transform((v) => v ?? null),
  alisTarihi: tarihSemasi, omurAy: z.number().int().min(1, 'Faydalı ömür 1 ile 600 ay arasındadır.').max(600, 'Faydalı ömür 1 ile 600 ay arasındadır.'),
  yontem: z.enum(AMORTISMAN_YONTEMLERI).prefault('normal'), kalintiDegeri: negatifOlmayanTutar.prefault(0),
  devirTarihi: tarihSemasi.nullish().transform((v) => v ?? null), devirBirikmisTl: negatifOlmayanTutar.nullish().transform((v) => v ?? null),
  aciklama: metin(500),
  // Makineye kimlikle bağlanır (Malzemeler demirbaş kartı, 1596); verilirse makine kodu makinenin kodundan alınır.
  makineId: z.number().int().positive().nullish().transform((v) => v ?? null),
};
const devirBirlikte = { message: 'Devir tarihi ve birikmiş amortisman birlikte girilir.', path: ['devirBirikmisTl'] };
export const sabitKiymetEkleGovdesi = z.object(sabitKiymetAlanlari)
  .refine((g) => (g.devirTarihi === null) === (g.devirBirikmisTl === null), devirBirlikte);
// Düzeltme bütün alanları sürümle taşır; para yazdığı için bilinmeyen alan reddedilir (ADR 0025 kural 10).
export const sabitKiymetGuncelleGovdesi = z.object({ ...sabitKiymetAlanlari, ...beklenenSurum }).strict()
  .refine((g) => (g.devirTarihi === null) === (g.devirBirikmisTl === null), devirBirlikte);
export const makineIdParametresi = z.object({ makineId: z.coerce.number<number>().int().positive() });
export const sabitKiymetPasifGovdesi = z.object({ pasifTarihi: tarihSemasi, ...beklenenSurum });
// Hesaplanan alanlar (TL) bugünün ayına göredir: buAyTl bu ayın amortismanı, birikmisTl ay sonu dahil birikmiş, netTl bedel eksi birikmiş.
export const sabitKiymetSatiri = z.object({
  id: z.number().int(), ad: z.string(), makineKodu: z.string().nullable(), paraBirimi: z.string(), bedel: numerik, kur: numerik,
  alisTarihi: tarihSemasi, omurAy: z.number().int(), yontem: z.enum(AMORTISMAN_YONTEMLERI), kalintiDegeri: numerik,
  devirTarihi: tarihSemasi.nullable(), devirBirikmisTl: numerik.nullable(), pasifTarihi: tarihSemasi.nullable(), aciklama: z.string().nullable(),
  surum: surumSemasi, olusturma: zamanSemasi, makineId: z.number().int().nullable(),
  bedelTl: numerik, buAyTl: numerik, birikmisTl: numerik, netTl: numerik,
  iz: kayitIziSemasi.optional(),
});
export type SabitKiymetSatiri = z.output<typeof sabitKiymetSatiri>;
export const sabitKiymetCevabi = z.object({ sabitKiymet: sabitKiymetSatiri });
export const sabitKiymetListesiCevabi = listeCevapSemasi(sabitKiymetSatiri);
export const makineSabitKiymetleriCevabi = z.object({ sabitKiymetler: z.array(sabitKiymetSatiri) });
export type MakineSabitKiymetleriCevabi = z.output<typeof makineSabitKiymetleriCevabi>;
export type SabitKiymetGuncelleGovdesi = z.input<typeof sabitKiymetGuncelleGovdesi>;
export type SabitKiymetEkleGovdesi = z.input<typeof sabitKiymetEkleGovdesi>;
// Aylık toplam amortisman (TL), eskiden yeniye; gelir tablosunda nakit dışı gider satırıdır.
export const amortismanCevabi = z.object({ aylar: z.array(z.object({ ay: z.string().regex(/^\d{4}-\d{2}$/), tutarTl: numerik })) });
// Kur ve faiz şeridi: bugüne kadar geçerli son kur ve faiz, kimin ne zaman girdiğiyle; sonGiris ileri tarihli giriş dahil en son yazılandır.
// Ortak kur ve faiz şeridi (939, 952 a): giriş yapan herkes okur. Kur satırının sürümü aynı günün düzeltmesi içindir; geçmiş son girişlerdir
// (düzeltme de giriş sayılır), en yeni başta.
// oncekiKur ve oncekiAylikYuzde şeridin artış/azalış işaretidir (2083): bir önceki tarihli değer, yoksa null.
export const KUR_FAIZ_GECMISI_BOYU = 8;
// 1700 b, 1725 a: günlük faiz kendi birimiyle ayrı tutulur; hesaplar finans ayarındaki birimi kullanır, o birimde oran yoksa öbürünü çevirir.
export const FAIZ_BIRIMLERI = ['aylik', 'gunluk'] as const;
const KUR_FAIZ_TURLERI = ['kur', 'faiz', 'gunluk_faiz'] as const;
export const kurFaizOzetiCevabi = z.object({
  bugun: tarihSemasi,
  kurlar: z.array(z.object({ paraBirimi: z.string(), tarih: tarihSemasi, kur: numerik, oncekiKur: numerik.nullable(), girenAd: z.string().nullable(), giris: zamanSemasi, surum: surumSemasi })),
  faizler: z.array(z.object({ paraBirimi: z.string(), gecerlilikBaslangic: tarihSemasi, aylikYuzde: numerik, oncekiAylikYuzde: numerik.nullable(), girenAd: z.string().nullable(), giris: zamanSemasi })),
  gunlukFaizler: z.array(z.object({ paraBirimi: z.string(), gecerlilikBaslangic: tarihSemasi, gunlukYuzde: numerik, girenAd: z.string().nullable(), giris: zamanSemasi })),
  faizBirimi: z.enum(FAIZ_BIRIMLERI),
  sonGiris: z.object({ tur: z.enum(KUR_FAIZ_TURLERI), giris: zamanSemasi, girenAd: z.string().nullable() }).nullable(),
  gecmis: z.array(z.object({
    tur: z.enum(KUR_FAIZ_TURLERI), paraBirimi: z.string(), deger: numerik, tarih: tarihSemasi, duzeltme: z.boolean(), girenAd: z.string().nullable(), giris: zamanSemasi,
  })).max(KUR_FAIZ_GECMISI_BOYU),
});
export type KurFaizOzeti = z.output<typeof kurFaizOzetiCevabi>;
// Kur ve faiz toplu yükleme (1083-1087): şablondan okunan satırlar birlikte yazılır ya da hiçbiri. Kayıtlı güne farklı değer
// atlanır, düzeltme tek tek yapılır (1085 a). Kur ileri tarihli olamaz, faiz olabilir (1086 a); bugün sunucuda bilinir.
export const KUR_FAIZ_TOPLU_SINIRI = 400;
// 1350 a, 1383 a: faiz çevirmeleri ve finansmanın tek tanımı zodsuz dosyadadır (istemci de değer olarak ithal eder).
export { aylikFaizdenGunluk, aylikFaizdenYillik, finansmanTutari, gunlukFaizdenAylik, vadeIndirimCarpani } from './finansman.ts';
const gunlukFaizSemasi = z.number().min(0, 'Günlük faiz sıfırdan küçük olamaz.')
  .refine((v) => ondalik(6, '')(v) === true, 'Günlük faiz en çok altı ondalık olabilir.')
  // Veritabanının kısıtıyla aynı, yuvarlamasız: sınırdaki değer burada geçip yazımda reddedilmesin.
  .refine((v) => (v * 365) / 12 <= 100, 'Günlük faiz aylık %100\'ü aşamaz.')
  .transform((v) => v.toFixed(6));
export const kurFaizTopluSatiri = z.discriminatedUnion('tur', [
  z.object({ tur: z.literal('kur'), paraBirimi: paraBirimiSemasi.refine((p) => p !== 'TRY', 'TRY için kur girilmez.'), tarih: tarihSemasi, deger: kurSemasi }),
  z.object({ tur: z.literal('faiz'), paraBirimi: paraBirimiSemasi, tarih: tarihSemasi, deger: aylikFaizSemasi }),
  z.object({ tur: z.literal('gunluk_faiz'), paraBirimi: paraBirimiSemasi, tarih: tarihSemasi, deger: gunlukFaizSemasi }),
]);
// 1700 b: aylık ve günlük faiz ayrı kayıttır; aynı para birimi ve günde ikisi birden girilebilir, aynı türün tekrarı reddedilir.
export const kurFaizTopluGovdesi = z.object({
  satirlar: z.array(kurFaizTopluSatiri).min(1, 'Dosyada satır yok.').max(KUR_FAIZ_TOPLU_SINIRI, `Tek seferde en çok ${KUR_FAIZ_TOPLU_SINIRI} satır.`),
}).superRefine((g, c) => {
  const gorulen = new Set<string>();
  g.satirlar.forEach((s, i) => {
    const anahtar = `${s.tur}|${s.paraBirimi}|${s.tarih}`;
    if (gorulen.has(anahtar)) c.addIssue({ code: 'custom', path: ['satirlar', i], message: `${i + 1}. satır aynı tür, para birimi ve tarihle ikinci kez var.` });
    gorulen.add(anahtar);
  });
});
export const kurFaizTopluCevabi = z.object({ eklenen: z.number().int(), ayni: z.number().int(), farkli: z.number().int() });
// Toplu yüklemenin önizlemesi ve şeridin kur grafiği (1089 a) aralıktaki kur ve faizi okur; şerit gibi giriş yapan herkes okur (952 a).
// Faizde aralıktan önce başlamış son oran da gelir: grafik aralığın başındaki oranı bilsin.
export const KUR_FAIZ_ARALIGI_GUN = 1830;
const gunFarki = (a: string, b: string) => (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000;
export const kurFaizAraligiSorgusu = z.object({ baslangic: tarihSemasi, bitis: tarihSemasi })
  .refine((s) => s.baslangic <= s.bitis, 'Başlangıç bitişten sonra olamaz.')
  .refine((s) => gunFarki(s.baslangic, s.bitis) <= KUR_FAIZ_ARALIGI_GUN, `Aralık en çok ${KUR_FAIZ_ARALIGI_GUN} gün olabilir.`);
export const kurFaizAraligiCevabi = z.object({
  kurlar: z.array(z.object({ paraBirimi: z.string(), tarih: tarihSemasi, kur: numerik })),
  faizler: z.array(z.object({ paraBirimi: z.string(), gecerlilikBaslangic: tarihSemasi, aylikYuzde: numerik })),
  gunlukFaizler: z.array(z.object({ paraBirimi: z.string(), gecerlilikBaslangic: tarihSemasi, gunlukYuzde: numerik })),
});
export type KurFaizAraligi = z.output<typeof kurFaizAraligiCevabi>;
// ---- Kur ve faiz matrisi (kart 2238) ----
// 2238-1 c: alış ve satış kuru aynı gün birlikte girilir. Eski tek kur tablosu (finans_kur) kart 3671'de çifte taşındı; yalnız geçmiş olarak durur.
// 2238-2 a: faiz türü başına (kredi, mevduat, politika) yıllık yüzde; yeni oran başlangıç gününden sonrasını etkiler.
export { FAIZ_TURLERI, KUR_TURLERI, ORAN_ESKIME_GUNU, ORAN_KULLANIMLARI, yillikFaizdenAylik, yillikFaizdenGunluk, yillikVadeIndirimCarpani } from './finansman.ts';
export type { FaizTuru, KurTuru } from './finansman.ts';
const kurCiftiAlanlari = {
  paraBirimi: paraBirimiSemasi.refine((p) => p !== 'TRY', 'TRY için kur girilmez.'), tarih: tarihSemasi, alis: kurSemasi, satis: kurSemasi,
};
const satisAlistanKucukDegil = (k: { alis: string; satis: string }) => Number(k.satis) >= Number(k.alis);
const SATIS_ALIS_ILETISI = 'Satış kuru alış kurundan küçük olamaz.';
export const kurCiftiGovdesi = z.object(kurCiftiAlanlari).refine(satisAlistanKucukDegil, { message: SATIS_ALIS_ILETISI, path: ['satis'] });
export const kurCiftiGuncelleGovdesi = z.object({ ...kurCiftiAlanlari, ...beklenenSurum }).refine(satisAlistanKucukDegil, { message: SATIS_ALIS_ILETISI, path: ['satis'] });
export const kurCiftiSatiri = z.object({ paraBirimi: z.string(), tarih: tarihSemasi, alis: numerik, satis: numerik, surum: surumSemasi, iz: kayitIziSemasi.optional() });
export const kurCiftiListesiCevabi = listeCevapSemasi(kurCiftiSatiri);
export type KurCifti = z.output<typeof kurCiftiSatiri>;
// TRY yıllık faizi yüksek olabildiği için üst sınır 1000'dir; dört ondalık.
const yillikFaizSemasi = z.number().min(0, 'Yıllık faiz 0 ile 1000 arasındadır.').max(1000, 'Yıllık faiz 0 ile 1000 arasındadır.')
  .refine((v) => ondalik(4, '')(v) === true, 'Faiz en çok dört ondalık olabilir.').transform((v) => v.toFixed(4));
export const oranEkleGovdesi = z.object({
  tur: z.enum(FAIZ_TURLERI_DEGER), paraBirimi: paraBirimiSemasi, gecerlilikBaslangic: tarihSemasi, yillikYuzde: yillikFaizSemasi, not: metin(200),
});
export const oranSatiri = z.object({
  id: z.number().int(), tur: z.enum(FAIZ_TURLERI_DEGER), paraBirimi: z.string(), gecerlilikBaslangic: tarihSemasi, yillikYuzde: numerik, not: z.string().nullable(), olusturma: zamanSemasi,
  iz: kayitIziSemasi.optional(),
});
export const oranListesiCevabi = listeCevapSemasi(oranSatiri);
export type FaizOrani = z.output<typeof oranSatiri>;
// Şerit ve Ayarlar matrisi: her para biriminin bugüne kadar geçerli son kur çifti ve her tür ve para biriminin son oranı.
// onceki* artış/azalış işaretidir (2083); yoksa null.
const ORAN_GIRIS_TURLERI = ['kur', ...FAIZ_TURLERI_DEGER] as const;
export const oranOzetiCevabi = z.object({
  bugun: tarihSemasi,
  kurlar: z.array(z.object({
    paraBirimi: z.string(), tarih: tarihSemasi, alis: numerik, satis: numerik, oncekiAlis: numerik.nullable(), oncekiSatis: numerik.nullable(),
    girenAd: z.string().nullable(), giris: zamanSemasi, surum: surumSemasi,
  })),
  faizler: z.array(z.object({
    tur: z.enum(FAIZ_TURLERI_DEGER), paraBirimi: z.string(), gecerlilikBaslangic: tarihSemasi, yillikYuzde: numerik, oncekiYillikYuzde: numerik.nullable(),
    not: z.string().nullable(), girenAd: z.string().nullable(), giris: zamanSemasi,
  })),
  sonGiris: z.object({ tur: z.enum(ORAN_GIRIS_TURLERI), giris: zamanSemasi, girenAd: z.string().nullable() }).nullable(),
  gecmis: z.array(z.object({
    tur: z.enum(ORAN_GIRIS_TURLERI), paraBirimi: z.string(), deger: numerik, ikinciDeger: numerik.nullable(), tarih: tarihSemasi, duzeltme: z.boolean(),
    girenAd: z.string().nullable(), giris: zamanSemasi,
  })).max(KUR_FAIZ_GECMISI_BOYU),
});
export type OranOzeti = z.output<typeof oranOzetiCevabi>;
// Matris şablonunun toplu yüklemesi: kur satırı alış ve satışı birlikte taşır; faiz satırı türüyle gelir. Kurallar 1083-1087 ile aynı:
// hepsi ya da hiçbiri, kayıtlı güne aynı ya da farklı değer atlanır (1085 a), kur ileri tarihli olamaz (1086 a).
export const oranTopluSatiri = z.discriminatedUnion('tur', [
  z.object({ tur: z.literal('kur'), ...kurCiftiAlanlari }).refine(satisAlistanKucukDegil, { message: SATIS_ALIS_ILETISI, path: ['satis'] }),
  z.object({ tur: z.literal('kredi'), paraBirimi: paraBirimiSemasi, tarih: tarihSemasi, yillikYuzde: yillikFaizSemasi, not: metin(200) }),
  z.object({ tur: z.literal('mevduat'), paraBirimi: paraBirimiSemasi, tarih: tarihSemasi, yillikYuzde: yillikFaizSemasi, not: metin(200) }),
  z.object({ tur: z.literal('politika'), paraBirimi: paraBirimiSemasi, tarih: tarihSemasi, yillikYuzde: yillikFaizSemasi, not: metin(200) }),
]);
export const oranTopluGovdesi = z.object({
  satirlar: z.array(oranTopluSatiri).min(1, 'Dosyada satır yok.').max(KUR_FAIZ_TOPLU_SINIRI, `Tek seferde en çok ${KUR_FAIZ_TOPLU_SINIRI} satır.`),
}).superRefine((g, c) => {
  const gorulen = new Set<string>();
  g.satirlar.forEach((s, i) => {
    const anahtar = `${s.tur}|${s.paraBirimi}|${s.tarih}`;
    if (gorulen.has(anahtar)) c.addIssue({ code: 'custom', path: ['satirlar', i], message: `${i + 1}. satır aynı tür, para birimi ve tarihle ikinci kez var.` });
    gorulen.add(anahtar);
  });
});
// Kur satırında ayni/farkli alış ve satış birlikte karşılaştırılarak verilir.
export const oranTopluCevabi = kurFaizTopluCevabi;
export const oranAraligiCevabi = z.object({
  kurlar: z.array(z.object({ paraBirimi: z.string(), tarih: tarihSemasi, alis: numerik, satis: numerik })),
  faizler: z.array(z.object({ tur: z.enum(FAIZ_TURLERI_DEGER), paraBirimi: z.string(), gecerlilikBaslangic: tarihSemasi, yillikYuzde: numerik })),
});
export type OranAraligi = z.output<typeof oranAraligiCevabi>;
export const kdvOraniKapatGovdesi = z.object({ oran: oranSemasi, gecerlilikBaslangic: tarihSemasi, gecerlilikBitis: tarihSemasi, ...beklenenSurum });
export const kdvOraniSatiri = z.object({ oran: numerik, gecerlilikBaslangic: tarihSemasi, gecerlilikBitis: tarihSemasi.nullable(), surum: surumSemasi, iz: kayitIziSemasi.optional() });
export const duzenliOdemeGovdesi = z.object({
  ad: z.string().trim().min(1, 'Ad boş olamaz.').max(100), kategori: z.enum(GIDER_KATEGORILERI).refine((k) => k !== 'kur_farki_gideri', 'Bu kategori düzenli ödeme olamaz.'),
  firmaId: kimlikSayisi.nullish().transform((v) => v ?? null), hesapId: kimlikSayisi.nullish().transform((v) => v ?? null),
  paraBirimi: paraBirimiSemasi.prefault('TRY'), tutar: tutarSemasi, kdvOrani: oranSemasi.prefault(0), ayinGunu: z.number().int().min(1).max(31), aktif: z.boolean().prefault(true),
  ...butceAlanlari,
});
export const duzenliOdemeGuncelleGovdesi = duzenliOdemeGovdesi.extend(beklenenSurum);
export const duzenliOdemeSemasi = z.object({
  id: z.number().int(), ad: z.string(), kategori: z.enum(GIDER_KATEGORILERI), firmaId: z.number().int().nullable(), hesapId: z.number().int().nullable(),
  paraBirimi: z.string(), tutar: numerik, kdvOrani: numerik, ayinGunu: z.number().int(), aktif: z.boolean(), ...butceDegerleri, olusturma: zamanSemasi, surum: surumSemasi,
});
// `donemGunu`: ödemenin ait olduğu gün (geç ödenen ayın son günü ya da erken ödenen sonraki ayın günü). Belge o günün tarihini, para hareketi `tarih`i taşır; boşsa ikisi aynıdır.
// `fatura` (5001): bu ödemenin zaten kayıtlı faturası; yeni gider açılmaz, faturanın kalanı ödenir. `kalan` kişinin gördüğü tutardır, değiştiyse reddedilir.
export const duzenliOdendiGovdesi = z.object({
  tarih: tarihSemasi, donemGunu: tarihSemasi.optional(), hesapId: kimlikSayisi, yontem: z.enum(NAKIT_YONTEMLERI),
  fatura: z.object({ id: kimlikSayisi, kalan: negatifOlmayanTutar }).optional(), ...onayKimligi, ...uyariOnayi,
});
// Aynı firmanın o dönemdeki kayıtlı gider belgesi; düzenli ödemenin faturası olabilir. `engel` doluysa bağlanmaz, nedeni yazılır.
export interface DuzenliFaturaAdayi { id: number; belgeNo: string | null; aciklama: string | null; belgeTarihi: string; vade: string; paraBirimi: string; toplam: string; kalan: string; engel: string | null }
export const butceGovdesi = z.object({ kategori: z.enum(BUTCE_KALEMLERI), baslangicAyi: tarihSemasi.refine((t) => t.endsWith('-01'), 'Dönem ayın ilk günüdür.'), aylikTutar: negatifOlmayanTutar });

// ---- Ayar ----
const istegeBagliTutar = negatifOlmayanTutar.nullish().transform((v) => v ?? null);
const istegeBagliIsaretli = isaretliTutarSemasi.nullish().transform((v) => v ?? null);
export const ayarAlanlari = z.object({
  sirketAdi: z.string().trim().min(1).max(200), sektor: z.enum(SEKTORLER), nakitEsigi: negatifOlmayanTutar,
  beklenenAylikSatis: istegeBagliTutar, beklenenTahsilGunu: z.number().int().min(0).max(365).nullish().transform((v) => v ?? null),
  riskToleransi: z.number().int().min(1).max(50), simulasyonSayisi: z.number().int().min(200).max(5000),
  cekKarsiliksizOlasiligi: z.number().min(0).max(50), batikGunu: z.number().int().min(30).max(730), anomaliEsigi: z.number().min(2).max(10),
  agirlikLikidite: z.number().int().min(0).max(100), agirlikNakit: z.number().int().min(0).max(100), agirlikKarlilik: z.number().int().min(0).max(100),
  agirlikVerimlilik: z.number().int().min(0).max(100), agirlikBorcluluk: z.number().int().min(0).max(100),
  bilancoDonen: istegeBagliIsaretli, bilancoStok: istegeBagliIsaretli, bilancoKvb: istegeBagliIsaretli, bilancoToplamBorc: istegeBagliIsaretli,
  bilancoOzkaynak: istegeBagliIsaretli, bilancoBirikmisKar: istegeBagliIsaretli, kurulumTamam: z.boolean(),
  // Gönderilmezse kayıtlı pay korunur: prototipin ayar gövdesi bu alanı taşımaz. Okunan ayar geri gönderilebilsin diye sayı metni de kabul edilir.
  caprazKurPayi: z.union([z.number(), z.string().trim().regex(/^\d{1,3}(\.\d{1,2})?$/, 'Sayı bekleniyor.').transform(Number)])
    .pipe(z.number().gt(0, 'Pay sıfırdan büyük olmalı.').max(100, 'Pay en çok %100 olur.')).nullish().transform((v) => v ?? null),
  // 1725 a: gönderilmezse kayıtlı birim korunur (çapraz kur payı gibi).
  faizBirimi: z.enum(FAIZ_BIRIMLERI).nullish().transform((v) => v ?? null),
});
export const ayarGuncelleGovdesi = ayarAlanlari.extend(beklenenSurum);
export const ayarSemasi = z.object({
  sirketAdi: z.string(), sektor: z.enum(SEKTORLER), nakitEsigi: numerik, beklenenAylikSatis: numerik.nullable(), beklenenTahsilGunu: z.number().int().nullable(),
  riskToleransi: z.number().int(), simulasyonSayisi: z.number().int(), cekKarsiliksizOlasiligi: numerik, batikGunu: z.number().int(), anomaliEsigi: numerik,
  agirlikLikidite: z.number().int(), agirlikNakit: z.number().int(), agirlikKarlilik: z.number().int(), agirlikVerimlilik: z.number().int(), agirlikBorcluluk: z.number().int(),
  bilancoDonen: numerik.nullable(), bilancoStok: numerik.nullable(), bilancoKvb: numerik.nullable(), bilancoToplamBorc: numerik.nullable(),
  bilancoOzkaynak: numerik.nullable(), bilancoBirikmisKar: numerik.nullable(), kurulumTamam: z.boolean(), caprazKurPayi: numerik,
  faizBirimi: z.enum(FAIZ_BIRIMLERI), surum: surumSemasi,
});
export const ayarCevabi = z.object({ ayar: ayarSemasi });

// ---- Danışman ve süreç ----
export const oneriDurumuGovdesi = z.object({
  bulguKimligi: z.string().regex(/^[A-Za-z0-9._:-]{1,80}$/), durum: z.enum(['acik', 'uygulaniyor', 'ertelendi', 'kapatildi']),
  erteleBitis: tarihSemasi.nullish().transform((v) => v ?? null),
});
export const oneriDurumuSatiri = z.object({ bulguKimligi: z.string(), durum: z.enum(['uygulaniyor', 'ertelendi', 'kapatildi']), erteleBitis: tarihSemasi.nullable() });
// K11 a: ay sonu maddeleri sabit listedir (ekranın on maddesi); listede olmayan madde yazılmaz.
export const kapanisGovdesi = z.object({ donem: z.string().regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/), madde: z.enum(KAPANIS_MADDELERI), isaretli: z.boolean() });
export const kapanisSatiri = z.object({ donem: z.string(), madde: z.string(), isaretli: z.boolean() });
// 3672: dönem kilidi. Kilitleme finans.yaz; açma yalnız yöneticidir (finans.donem-ac) ve gerekçe ister.
export const donemSemasi = z.string().regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/, 'Dönem YYYY-AA biçimindedir.');
// Eksik kapanış maddesi varken gerekçe zorunludur; eksiği sunucu sayar (5303 a).
export const donemKilitleGovdesi = z.object({ donem: donemSemasi, neden: z.string().trim().min(3, 'Kilitleme gerekçesi en az 3 karakter.').max(300, 'En çok 300 karakter.').optional() });
export const donemAcGovdesi = z.object({ donem: donemSemasi, neden: z.string().trim().min(3, 'Açma gerekçesi en az 3 karakter.').max(300, 'En çok 300 karakter.') });
export const donemKilidiSatiri = z.object({
  id: z.number().int(), donem: z.string(), islem: z.enum(['kilitle', 'ac']), neden: z.string().nullable(), kisiId: z.number().int(), kisiAdi: z.string().nullable(), zaman: z.string(),
});
// `bugun`: sunucunun tesis günü. Ayın bitip bitmediğine ekran da buna bakar, cihazın saatine değil.
export const donemKilitleriCevabi = z.object({ bugun: tarihSemasi, kilitliDonemler: z.array(z.string()), gecmis: z.array(donemKilidiSatiri) });
export const donemKilidiDurumuCevabi = z.object({ donem: z.string(), kilitli: z.boolean() });
export const skorSatiri = z.object({ gun: tarihSemasi, skor: z.number().int(), nakit: numerik.nullable() });

// ---- Toplu içe aktarma (yalnız açık belge; firma tam eşleşmeyle, FNS-50) ----
export const topluSatir = z.object({
  belgeTarihi: tarihSemasi, yon: z.enum(YONLER), kategori: z.enum(KATEGORILER), firma: z.string().trim().min(1, 'Firma boş olamaz.').max(200),
  belgeNo: metin(16), aciklama: metin(500), tutar: tutarSemasi, kdvOrani: oranSemasi, vade: tarihSemasi,
  paraBirimi: paraBirimiSemasi.prefault('TRY'), kur: kurBos,
  // Birim dosyada adıyla yazılır; sunucu geçerli departmanla tam eşler.
  butceBirimi: metin(200), butceKalemi: z.enum(BUTCE_GIDER_KALEMLERI).nullish().transform((v) => v ?? null),
});
export const topluAktarGovdesi = z.object({ satirlar: z.array(topluSatir).min(1).max(TOPLU_AKTARIM_SINIRI, `Tek seferde en çok ${TOPLU_AKTARIM_SINIRI} satır.`), ...uyariOnayi });
export const topluAktarCevabi = z.object({ eklenen: z.number().int() });

// ---- Listeler ----
const sayfaliSorgu = z.object({ ...sayfaSorguAlanlari, iptalDahil: mantiksal });
export const finansListeSorgusu = sayfaliSorgu;
// Kayıtlar'ın "İptal edilen" süzgeci: iptaller öteki listelere karışmadan ayrı okunur.
export const iptalliListeSorgusu = sayfaliSorgu.extend({ yalnizIptal: mantiksal });
export const belgeListesiCevabi = listeCevapSemasi(belgeSemasi);
export const odemeListesiCevabi = listeCevapSemasi(odemeSemasi);
export const dagilimListesiCevabi = listeCevapSemasi(dagilimSemasi);
export const mahsupListesiCevabi = listeCevapSemasi(mahsupSemasi);
export const cekListesiCevabi = listeCevapSemasi(cekSemasi);
export const hesapListesiCevabi = listeCevapSemasi(hesapSemasi);
export const virmanListesiCevabi = listeCevapSemasi(virmanSemasi);
export const kurListesiCevabi = listeCevapSemasi(kurSatiri);
// Ana sayfa panosu: her dövizin bugüne kadar girilmiş son kuru (TRY yok). Kur hiç girilmemiş döviz listede yoktur.
// Rakamlar TL karşılığıdır (belge kendi kuruyla, hesap bakiyesi son kurla). Nakit, kuru girilmemiş dövizli aktif hesap varsa
// ya da hiç aktif hesap yoksa null'dır: eksik kurla toplam uydurulmaz.
const sayiVeTutar = z.object({ sayi: z.number().int(), tutarTl: numerik });
export const finansOzetiCevabi = z.object({
  kurlar: z.array(z.object({ paraBirimi: z.string(), kur: numerik, tarih: tarihSemasi })),
  gecikenTahsilat: sayiVeTutar,
  yaklasanOdeme: sayiVeTutar,
  // Kart #162: faturası gelmemiş siparişlerin aynı penceredeki ödemeleri; yaklasanOdeme'ye eklenmez, ayrı gösterilir. Kuru eksik kalem varsa tutar null.
  yaklasanSiparis: z.object({ sayi: z.number().int(), tutarTl: numerik.nullable() }),
  portfoyCek: sayiVeTutar,
  nakitTl: numerik.nullable(),
  // Yönetici şirket özeti: finans ana sayfasındaki Alacağım, Borcum ve Aylık ortalama kâr ile aynı tanım (TL).
  alacakTl: numerik, borcTl: numerik, aylikKarTl: numerik,
});
export type FinansOzetiCevabi = z.output<typeof finansOzetiCevabi>;
// Yönetici paneli grafiği: son 6-12 ay (içinde bulunulan ay dahil), eskiden yeniye; KDV hariç TL. İlk belgeden önceki ay null.
export const aylikSeriSorgusu = z.object({ ay: z.coerce.number<number>().int().min(6).max(12).prefault(12) });
export const aylikSeriCevabi = z.object({
  aylar: z.array(z.object({ ay: z.string().regex(/^\d{4}-\d{2}$/), gelirTl: numerik.nullable(), giderTl: numerik.nullable() })),
});
export type AylikSeriCevabi = z.output<typeof aylikSeriCevabi>;
export const kdvOraniListesiCevabi = listeCevapSemasi(kdvOraniSatiri);
export const faizListesiCevabi = listeCevapSemasi(faizSatiri);
export const genelGiderOraniListesiCevabi = listeCevapSemasi(genelGiderOraniSatiri);
export const duzenliOdemeListesiCevabi = listeCevapSemasi(duzenliOdemeSemasi);
export const esitlemeListesiCevabi = listeCevapSemasi(esitlemeSemasi);
export const oneriListesiCevabi = listeCevapSemasi(oneriDurumuSatiri);
export const kapanisListesiCevabi = listeCevapSemasi(kapanisSatiri);
export const skorListesiCevabi = listeCevapSemasi(skorSatiri);

// ---- Siparişten beklenen ödemeler (kart #1124) ----
// Satın alma siparişe çevirirken ödeme planını yazar; faturası bağlanmamış siparişin planı finansın ödenecekleridir.
export const SIPARIS_ODEME_YONTEMLERI = ['nakit', 'banka', 'kredi_karti', 'cek', 'senet'] as const;
export type SiparisOdemeYontemi = (typeof SIPARIS_ODEME_YONTEMLERI)[number];
export const beklenenOdemelerCevabi = z.object({
  odemeler: z.array(z.object({
    id: z.number().int(), talepId: z.string(), teklifId: z.string(), siparisNo: z.string(), sira: z.number().int(), tur: z.enum(['avans', 'vade']), vade: tarihSemasi,
    yontem: z.enum(SIPARIS_ODEME_YONTEMLERI), firmaId: z.number().int(), firmaAdi: z.string(), paraBirimi: z.string(), tutar: numerik,
    // Kart #162: tahmini TL karşılığı (dövizde bugüne kadarki son kur); kur girilmemişse null.
    tutarTl: numerik.nullable(),
    // Borç B15: nakit tahminine giren tutar (ödenmiş avans düşülmüş TL; kur yoksa null). Vadesi geçen satır tahmine girmez, listede kalır.
    tahminTl: numerik.nullable(), avansDusulenTl: numerik, gecikmis: z.boolean(),
    // Aynı tedarikçinin siparişe bağlanmamış alış faturası var: tutar düşülmez, kullanıcı bağı kontrol eder.
    bagsizFatura: z.boolean(),
  })),
});
export type BeklenenOdemelerCevabi = z.output<typeof beklenenOdemelerCevabi>;

// ---- Satış siparişinden beklenen tahsilat (kart 2132c, karar 2132-1) ----
// Onaylanan sipariş KDV dahil toplamıyla düşer; vade sevk günü artı vade günüdür. Kalan, siparişe bağlı satış faturalarının (iade düşülerek)
// siparişin para birimindeki toplamı çıkarılmış tutardır; kalanı olmayan sipariş listede yoktur.
export const SEVK_KAYNAKLARI = ['termin', 'plan', 'gercek'] as const;
export const beklenenTahsilatlarCevabi = z.object({
  tahsilatlar: z.array(z.object({
    id: z.number().int(), siparisId: z.number().int(), siparisNo: z.string(), firmaId: z.number().int(), firmaAdi: z.string(), paraBirimi: z.string(),
    tutar: numerik, faturalanan: numerik, kalan: numerik, kalanTl: numerik.nullable(),
    sevkTarihi: tarihSemasi, sevkKaynagi: z.enum(SEVK_KAYNAKLARI), vadeGun: z.number().int(), vade: tarihSemasi, gecikmis: z.boolean(),
    // Siparişe başka para biriminde fatura bağlanmış: kalan o faturayı saymaz, kullanıcı kontrol eder.
    baskaParaBirimi: z.boolean(),
  })),
});
export type BeklenenTahsilatlarCevabi = z.output<typeof beklenenTahsilatlarCevabi>;

// ---- Birim maliyetleri (kart #1187): malzeme birim maliyeti, istasyon ve kişi saatlik maliyeti ----
// Satır yoksa maliyet bilinmiyordur. Tutar dört ondalıktır; cevapta metindir (numeric).
export const MALIYET_TURLERI = ['malzeme', 'istasyon', 'kisi'] as const;
export const maliyetTutariSemasi = z.number().min(0, 'Maliyet sıfırdan küçük olamaz.').max(1e9, 'Maliyet çok büyük.')
  .refine((v) => Math.abs(v * 1e4 - Math.round(v * 1e4)) < 1e-6, 'Maliyet en çok dört ondalık olabilir.').transform((v) => v.toFixed(4));
export const maliyetTuruParametresi = z.object({ tur: z.enum(MALIYET_TURLERI) });
// surum: kayıt ilk kez giriliyorsa null, düzeltmede okunan sürüm.
export const maliyetYazGovdesi = z.object({
  anahtar: kimlikSayisi, birimMaliyet: maliyetTutariSemasi, paraBirimi: paraBirimiSemasi.prefault('TRY'), surum: surumSemasi.nullable(),
});
export const maliyetSatiri = z.object({
  anahtar: z.number().int(), birimMaliyet: numerik, paraBirimi: z.string(), guncelleme: zamanSemasi, guncelleyenId: z.number().int(), surum: surumSemasi,
});
export type MaliyetSatiri = z.output<typeof maliyetSatiri>;
// 2574 (2572): kayıt kaldırılınca maliyet yeniden bilinmiyordur (satır yok); sıfır yazılmaz. Sürüm okunan satırdandır.
export const maliyetKaldirParametresi = z.object({ tur: z.enum(MALIYET_TURLERI), anahtar: z.coerce.number<number>().int().positive() });
export const maliyetKaldirGovdesi = z.object({ ...beklenenSurum }).strict();
export const maliyetKaldirCevabi = z.object({ kaldirilan: z.object({ tur: z.enum(MALIYET_TURLERI), anahtar: z.number().int() }) });
// 2593 (2589 b): istasyon saatlik maliyeti yalnız Finans sayfasından yazılır. Liste her aktif kaynağı ve maliyeti olan pasif
// kaynağı taşır; maliyet null ise girilmemiştir (bilinmiyor), sıfır değildir. Kişi türü yoktur: kişi başı değer Finans'ta
// gösterilmez (2598 c); grup değeri 2602 ile gelir.
export const SAATLIK_MALIYET_TURLERI = ['istasyon'] as const;
export const saatlikMaliyetTuruParametresi = z.object({ tur: z.enum(SAATLIK_MALIYET_TURLERI) });
export const saatlikMaliyetSatiri = z.object({
  anahtar: z.number().int(), kod: z.string().nullable(), ad: z.string(), aktif: z.boolean(), maliyet: maliyetSatiri.nullable(),
});
export type SaatlikMaliyetSatiri = z.output<typeof saatlikMaliyetSatiri>;
export const saatlikMaliyetListesiCevabi = z.object({ satirlar: z.array(saatlikMaliyetSatiri) });
// 4106 (a): satın alınan malzemenin birim maliyeti Finans'ın Malzeme maliyetleri sayfasında yazılır. Liste her aktif kartı taşır;
// yürürlükte Standart rotası olan kart listede yoktur (maliyeti rotadan hesaplanır). Maliyeti olan pasif ya da bulunamayan kart da
// görünür ki kaldırılabilsin (aktif false). kesildi: aktif kart sınırı aşıldı, liste eksiktir. kullanilanFiyat: maliyeti girilmemiş kartta
// hesapların kullandığı ₺ birim fiyat ve kaynağı (4675, 4897; alisGunu yalnız son alışta); maliyeti girilmiş ya da hiç fiyatı olmayan kartta null.
export const malzemeMaliyetSatiri = z.object({
  anahtar: z.number().int(), kod: z.string().nullable(), ad: z.string().nullable(), tur: z.string().nullable(), birim: z.string().nullable(),
  aktif: z.boolean(), maliyet: maliyetSatiri.nullable(),
  kullanilanFiyat: z.object({ birimFiyat: z.string(), kaynak: z.enum(['satin-alma', 'son-alis']), alisGunu: z.string().nullable() }).nullable(),
});
export type MalzemeMaliyetSatiri = z.output<typeof malzemeMaliyetSatiri>;
export const malzemeMaliyetListesiCevabi = z.object({ satirlar: z.array(malzemeMaliyetSatiri), kesildi: z.boolean() });
export const maliyetCevabi = z.object({ maliyet: maliyetSatiri });
export const maliyetListesiCevabi = listeCevapSemasi(maliyetSatiri);

// 260 a: satış faturasına bağlanabilecek siparişler (firmanın onaylı ve kapanmış siparişleri, yeniden eskiye).
export const satisSiparisleriSorgusu = z.object({ firmaId: z.coerce.number<number>().int().positive().max(2147483647) });
// faturaKalani: KDV dahil toplamdan bağlı faturaların düşülmüşü, siparişin para biriminde; tamamı faturalanmışta sıfır, aşılmışta eksi. Toplamı bilinmeyen siparişte null.
export const satisSiparisiSemasi = z.object({
  id: z.number().int(), no: z.string(), durum: z.enum(['onayli', 'kapandi']), siparisTarihi: tarihSemasi, musteriSiparisNo: z.string().nullable(),
  faturaKalani: z.object({ paraBirimi: z.string(), kalan: numerik }).nullable(),
});
export const satisSiparisleriCevabi = z.object({ siparisler: z.array(satisSiparisiSemasi) });
export type SatisSiparisi = z.output<typeof satisSiparisiSemasi>;
export type SatisSiparisleriCevabi = z.output<typeof satisSiparisleriCevabi>;
// 302 a: satış faturasına bağlanabilecek sevkler (siparişin iptal edilmemiş teslimat işleri; durum Sevkiyat'ın iş durumudur). 4720: araç planı
// olmadan depodan çıkan üründe id null, kalemId ve adet doludur; bizimArac: firma almadı, bizim araçla gitti (5416).
export const satisSevkleriSorgusu = z.object({ siparisId: z.coerce.number<number>().int().positive().max(2147483647) });
export const satisSevkiSemasi = z.object({
  id: z.number().int().nullable(), kalemId: z.number().int().nullable(), tarih: tarihSemasi, belgeNo: z.string().nullable(), durum: z.string(), adet: numerik.nullable(),
  // 4935: aynı irsaliyeyle giden iki sevk kalemiyle ayırt edilir.
  malzemeAd: z.string().nullable(), birim: z.string().nullable(), bizimArac: z.boolean().optional(),
  // 5818: adedin, müşteriden dönenin yerine giden kısmı; ikinci kez faturalanmaz.
  iadeYerine: z.number().positive().optional(),
});
export const satisSevkleriCevabi = z.object({ sevkler: z.array(satisSevkiSemasi) });
export type SatisSevki = z.output<typeof satisSevkiSemasi>;
export type SatisSevkleriCevabi = z.output<typeof satisSevkleriCevabi>;

// ---- Vergi beyanı (1846, TKV-2 a) ----
// Son günler kuraldan üretilir; yalnız "verildi" işareti saklanır. İşaret hedef durumu söyler: ikinci kez gelirse sonuç değişmez, sürüm gerekmez.
export const VERGI_KODLARI = ['kdv-tevkifat', 'muhtasar', 'kdv', 'gecici-vergi', 'kurumlar-vergisi', 'gelir-vergisi'] as const;
export const vergiBeyaniGovdesi = z.object({ sonGun: tarihSemasi, kod: z.enum(VERGI_KODLARI), verildi: z.boolean() });
const gunAraligi = (s: { baslangic: string; bitis: string }): number => (Date.parse(`${s.bitis}T00:00:00Z`) - Date.parse(`${s.baslangic}T00:00:00Z`)) / 86_400_000;
export const VERGI_BEYANI_AZAMI_GUN = 400;
export const vergiBeyaniSorgusu = z.object({ baslangic: tarihSemasi, bitis: tarihSemasi })
  .refine((s) => !(gunAraligi(s) >= 0 && gunAraligi(s) <= VERGI_BEYANI_AZAMI_GUN) ? Number.isNaN(gunAraligi(s)) : true,
    { message: `Aralık en çok ${VERGI_BEYANI_AZAMI_GUN} gündür ve bitiş başlangıçtan önce olamaz.`, path: ['bitis'] });
export const vergiBeyaniSatiri = z.object({
  sonGun: tarihSemasi, kod: z.enum(VERGI_KODLARI), ad: z.string(), donem: z.string(), verildi: z.boolean(),
  isaretleyen: z.string().nullable(), isaretleme: zamanSemasi.nullable(),
});
export const vergiBeyanlariCevabi = z.object({ satirlar: z.array(vergiBeyaniSatiri) });
export type VergiBeyaniSatiri = z.output<typeof vergiBeyaniSatiri>;

// ---- 2540: tedarikçi alacağı (kalanı kapatılmış siparişte gerçekleşen değeri aşan avans) ----
// Kayıt "teyit bekliyor" başlar (2544 a): sistem avansın ödendiğini bilmez. Finans açar (avans ödendi) ya da düşürür (ödenmedi);
// açık alacak tahsil ya da mahsupla kapanır. Tutar KDV dahil, sipariş dövizindedir.
export const TEDARIKCI_ALACAGI_DURUMLARI = ['teyit_bekliyor', 'acik', 'dusuldu', 'kapandi'] as const;
export const tedarikciAlacagiSemasi = z.object({
  id: z.number().int(), talepId: z.string(), teklifId: z.string(), siparisNo: z.string(), firmaId: z.number().int(), firmaAdi: z.string(),
  paraBirimi: z.string(), tutar: numerik, durum: z.enum(TEDARIKCI_ALACAGI_DURUMLARI), aciklama: z.string().nullable(),
  durumDegistirenAdi: z.string().nullable(), durumZamani: zamanSemasi.nullable(), olusturma: zamanSemasi, surum: surumSemasi,
});
export type TedarikciAlacagi = z.infer<typeof tedarikciAlacagiSemasi>;
export const tedarikciAlacaklariCevabi = z.object({ alacaklar: z.array(tedarikciAlacagiSemasi) });
export type TedarikciAlacaklariCevabi = z.infer<typeof tedarikciAlacaklariCevabi>;
export const tedarikciAlacagiDurumGovdesi = z.object({
  ...beklenenSurum, durum: z.enum(['acik', 'dusuldu', 'kapandi']), aciklama: metin(500),
});
export type TedarikciAlacagiDurumYazimi = z.output<typeof tedarikciAlacagiDurumGovdesi>;
export const tedarikciAlacagiCevabi = z.object({ alacak: tedarikciAlacagiSemasi });

// ---- 3673: ikinci kişi onayı ----
// Eşik işlem başınadır (ödeme, iptal, bakiye eşitleme); boş eşik o işlem için onay istemez. Tutar TL karşılığıdır, eşik dahildir (>=).
export const ONAY_TURLERI = ['odeme', 'iptal', 'esitleme'] as const;
export const ONAY_DURUMLARI = ['bekliyor', 'onaylandi', 'reddedildi', 'kullanildi', 'vazgecildi'] as const;
const esikSemasi = z.string().trim().regex(/^[1-9]\d{0,15}(\.\d{1,2})?$/, 'Eşik sıfırdan büyük bir tutardır (en çok iki ondalık).').nullable();
export const onayAyariGovdesi = z.object({ ...beklenenSurum, esikOdeme: esikSemasi, esikIptal: esikSemasi, esikEsitleme: esikSemasi });
export const onayAyariSemasi = z.object({
  esikOdeme: numerik.nullable(), esikIptal: numerik.nullable(), esikEsitleme: numerik.nullable(), surum: surumSemasi,
  guncelleyenAdi: z.string().nullable(), guncelleme: zamanSemasi.nullable(),
});
export const onayAyariCevabi = z.object({ ayar: onayAyariSemasi });
// Talep, komutun kendisini taşır: hedef (örn. odeme:ekle, belge:12:iptal, hesap:3:esitle) ve komutun gövdesi. Onay yalnız bu komuta yarar.
export const onayTalepGovdesi = z.object({ tur: z.enum(ONAY_TURLERI), hedef: z.string().trim().min(3).max(40), govde: z.record(z.string(), z.unknown()), gerekce: z.string().trim().min(3, 'Gerekçe en az 3 karakter.').max(300) });
export const onayKararGovdesi = z.object({ ...beklenenSurum, not: metin(300) });
export const onayRedGovdesi = z.object({ ...beklenenSurum, not: z.string().trim().min(3, 'Red gerekçesi en az 3 karakter.').max(300) });
export const onayVazgecGovdesi = z.object({ ...beklenenSurum });
export const onayUygulaGovdesi = z.object({ ...beklenenSurum, ...uyariOnayi });
// 3673 N1: ikinci kişi komutu görerek karar verir: firma, hesap, tarih ve belge para biriminde tutar (komutun gövdesinden ve kayıtlardan okunur).
// Sonuçlanmamış ödeme talebinde: ayniGunTl firmaya aynı gün yapılmış ödemelerin, ayniGunTalepTl aynı firma ve gün için açık öteki taleplerin TL toplamı; yoksa boş.
export const onayAyrintisiSemasi = z.object({ firma: z.string().nullable(), hesap: z.string().nullable(), tarih: z.string().nullable(), tutar: z.string().nullable(), iptalNedeni: z.string().nullable(), ayniGunTl: numerik.nullable(), ayniGunTalepTl: numerik.nullable() });
export const onayTalepSemasi = z.object({
  id: z.number().int(), tur: z.enum(ONAY_TURLERI), hedef: z.string(), tutarTl: numerik, gerekce: z.string().nullable(), ayrinti: onayAyrintisiSemasi,
  talepEdenId: z.number().int(), talepEdenAdi: z.string().nullable(), talepZamani: zamanSemasi,
  durum: z.enum(ONAY_DURUMLARI), kararVerenAdi: z.string().nullable(), kararZamani: zamanSemasi.nullable(), kararNotu: z.string().nullable(),
  kullanimZamani: zamanSemasi.nullable(), surum: surumSemasi,
});
export type OnayTalebi = z.output<typeof onayTalepSemasi>;
export const onayTalebiCevabi = z.object({ talep: onayTalepSemasi });
export const onayTalepleriSorgusu = z.object({ durum: z.enum(ONAY_DURUMLARI).optional() });
export const onayTalepleriCevabi = z.object({ talepler: z.array(onayTalepSemasi) });
