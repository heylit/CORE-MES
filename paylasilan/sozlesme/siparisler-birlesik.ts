import { z } from 'zod';
import { kayitIziSemasi, kayitOnaylariSemasi } from '../kayit-izi.ts';
import { listeCevapSemasi } from '../liste.ts';
import { ondalikMetinSemasi } from '../ondalik.ts';
import { tarihSemasi } from '../zaman.ts';
import { LOGO_OTOMATIK_ALMA_TURLERI, logoAynaKalemi } from './logo.ts';
import { satisProjesiOzetiSemasi, siparisListeSatiriSemasi, siparisListesiSorgusu, teklifListesiSorgusu, teklifSemasi } from './siparisler.ts';

// 4763 S2: satış siparişleri tek listede. "core" gerçek siparişdir; "logo" eksiği yüzünden henüz sipariş olmamış, ayrılmış CORE numarasıyla
// bekleyen Logo belgesidir (stok, plan ve sevkiyat onu okumaz). Senkron açılmadan önceki tarihli belge listede yoktur, yalnız sayısı gelir.

// Belgede neyin eksik olduğu. satir: kart dışındaki satır eksiği (birim, KDV, siparişe girmeyen kart); eklenecek: eksiği giderilmiş, onaylı
// siparişe eklenmeyi bekleyen satır; diger: yukarıdakilere girmeyen başlık eksiği (döviz gibi; nedenlerde yazar); logodaDegisti: sipariş
// olduktan sonra Logo'da değişti, silindi ya da iptal edildi ve kimse bakmadı.
export const logoEksigiSemasi = z.object({
  malzeme: z.number().int().nonnegative(),
  satir: z.number().int().nonnegative(),
  eklenecek: z.number().int().nonnegative(),
  fiyat: z.number().int().nonnegative(),
  firma: z.boolean(),
  termin: z.boolean(),
  diger: z.boolean(),
  logodaDegisti: z.boolean(),
});
export type LogoEksigi = z.output<typeof logoEksigiSemasi>;

// eksik: eksiği giderilince sipariş olur; oneri: Logo'da öneri; cift-sayim: çift sayım şüphesi; iptal: Logo'da iptal ya da silinmiş;
// okunamadi: içeriği okunamadı; alinmaz: açık satırı kalmamış (tamamı sevk edilmiş ya da kapalı).
export const LOGO_BEKLEYEN_HALLERI = ['eksik', 'oneri', 'cift-sayim', 'iptal', 'okunamadi', 'alinmaz'] as const;
export type LogoBekleyenHali = (typeof LOGO_BEKLEYEN_HALLERI)[number];

export const logoBekleyenBelgeSemasi = z.object({
  logoKayitNo: z.number().int().positive(),
  // Ayrılmış CORE numarası; numara almayan belgede (çift sayım şüphesi, okunamadı) null.
  no: z.string().nullable(),
  logoNo: z.string(),
  tarih: tarihSemasi,
  // Logo satırlarının en erken termini; Logo'da yoksa null.
  termin: tarihSemasi.nullable(),
  hal: z.enum(LOGO_BEKLEYEN_HALLERI),
  eksik: logoEksigiSemasi,
  nedenler: z.array(z.string()),
  // Logo'daki cari; coreFirma o carinin CORE'da şimdi bağlı olduğu firma (null: yok).
  cariKodu: z.string().nullable(),
  cariAdi: z.string().nullable(),
  coreFirma: z.object({ id: z.number().int().positive(), ad: z.string() }).nullable(),
  musteriSiparisNo: z.string().nullable(),
  // Fiyatı görmeyene null.
  net: ondalikMetinSemasi.nullable(),
  paraBirimi: z.string().nullable(),
  kalemler: z.array(logoAynaKalemi),
});
export type LogoBekleyenBelge = z.output<typeof logoBekleyenBelgeSemasi>;

export const SIPARIS_KUMELERI = ['eksik', 'oneri', 'cift-sayim'] as const;
export type SiparisKumesi = (typeof SIPARIS_KUMELERI)[number];
// 5050: listenin kaynak süzgeci. "logo" Logo'dan alınanlar ile sipariş ya da teklif olmayı bekleyen Logo belgeleri, "core" CORE'da açılanlardır.
export const KAYIT_KAYNAKLARI = ['core', 'logo'] as const;
export type KayitKaynagi = (typeof KAYIT_KAYNAKLARI)[number];
export const birlesikSiparisSorgusu = siparisListesiSorgusu.omit({ malzemeNo: true }).extend({ kume: z.enum(SIPARIS_KUMELERI).optional(), kaynak: z.enum(KAYIT_KAYNAKLARI).optional() });
export type BirlesikSiparisSuzgeci = z.output<typeof birlesikSiparisSorgusu>;

export const birlesikSiparisSatiriSemasi = z.discriminatedUnion('kaynak', [
  siparisListeSatiriSemasi.extend({ kaynak: z.literal('core'), eksik: logoEksigiSemasi.nullable() }),
  logoBekleyenBelgeSemasi.extend({ kaynak: z.literal('logo') }),
]);
export type BirlesikSiparisSatiri = z.output<typeof birlesikSiparisSatiriSemasi>;
export const birlesikSiparisCevabi = listeCevapSemasi(birlesikSiparisSatiriSemasi).extend({
  // Aramaya, firmaya ve durum sekmesine uyanların küme başına sayısı.
  kumeler: z.array(z.object({ deger: z.enum(SIPARIS_KUMELERI), sayi: z.number().int().nonnegative() })),
  senkronOncesi: z.number().int().nonnegative(),
});
export type BirlesikSiparisCevabi = z.output<typeof birlesikSiparisCevabi>;

// 4763 S6: teklifler ile henüz teklif olmamış Logo teklifleri tek listede. Logo'da teklifin öneri hâli ayrıca süzülmez.
export const TEKLIF_KUMELERI = ['eksik', 'cift-sayim'] as const;
export type TeklifKumesi = (typeof TEKLIF_KUMELERI)[number];
export const birlesikTeklifSorgusu = teklifListesiSorgusu.omit({ malzemeNo: true }).extend({ kume: z.enum(TEKLIF_KUMELERI).optional(), kaynak: z.enum(KAYIT_KAYNAKLARI).optional() });
export type BirlesikTeklifSuzgeci = z.output<typeof birlesikTeklifSorgusu>;
// 5045: teklif satırının geçerli kalemleri (kabul edilen, yoksa son sürümünki), tutarı ve bağlı belgelerinin numaraları. Alanları taşımayan
// eski sabit cevaplar (ekran testleri) boş sayılır; sunucu her zaman yazar.
export const teklifListeKalemiSemasi = z.object({
  id: z.number().int(),
  sira: z.number().int(),
  // Kartsız kalemde null; o kalemi tanımı anlatır.
  malzemeKodu: z.string().nullable(),
  malzemeAdi: z.string().nullable(),
  tanim: z.string(),
  birim: z.string().nullable(),
  miktar: ondalikMetinSemasi,
  siparisBirimi: z.object({ ad: z.string(), miktar: ondalikMetinSemasi }).nullable(),
  proje: satisProjesiOzetiSemasi.nullable(),
});
export type TeklifListeKalemi = z.output<typeof teklifListeKalemiSemasi>;
export const teklifListeSatiriSemasi = teklifSemasi.extend({
  kalemler: z.array(teklifListeKalemiSemasi).optional(),
  // KDV hariç, iskontolu; hangi sürümün tutarı olduğu tutarSurumNo'dadır. Sürümsüz teklifte ve fiyatı görmeyene null.
  tutar: ondalikMetinSemasi.nullable().optional(),
  tutarSurumNo: z.number().int().nullable().optional(),
  musteriRfqNo: z.string().nullable().optional(),
  siparisNo: z.string().nullable().optional(),
  musteriSiparisNo: z.string().nullable().optional(),
  logodanAlindi: z.boolean().optional(),
  iz: kayitIziSemasi.optional(),
  onaylar: kayitOnaylariSemasi.optional(),
});
export type TeklifListeSatiri = z.output<typeof teklifListeSatiriSemasi>;
export const birlesikTeklifSatiriSemasi = z.discriminatedUnion('kaynak', [
  teklifListeSatiriSemasi.extend({ kaynak: z.literal('core'), eksik: logoEksigiSemasi.nullable() }),
  logoBekleyenBelgeSemasi.extend({ kaynak: z.literal('logo') }),
]);
export type BirlesikTeklifSatiri = z.output<typeof birlesikTeklifSatiriSemasi>;
export const birlesikTeklifCevabi = listeCevapSemasi(birlesikTeklifSatiriSemasi).extend({
  kumeler: z.array(z.object({ deger: z.enum(TEKLIF_KUMELERI), sayi: z.number().int().nonnegative() })),
  senkronOncesi: z.number().int().nonnegative(),
});
export type BirlesikTeklifCevabi = z.output<typeof birlesikTeklifCevabi>;

// 4763 S4: satın alma siparişi listesi istemcide süzülür; bekleyen belgeler ve siparişlerin Logo'da kalan satırları ona ayrı gelir.
export const logoBekleyenlerCevabi = z.object({
  belgeler: z.array(logoBekleyenBelgeSemasi), senkronOncesi: z.number().int().nonnegative(),
  eksikler: z.array(z.object({ siparisId: z.number().int().positive(), eksik: logoEksigiSemasi })),
});
export type LogoBekleyenlerCevabi = z.output<typeof logoBekleyenlerCevabi>;

// Tek belge: bekleyen belgenin ayrıntısı. Belge bu arada sipariş olduysa `siparisId` dolu gelir, ekran siparişe gider.
export const logoBelgeAyrintisiCevabi = z.object({ siparisId: z.number().int().positive().nullable(), belge: logoBekleyenBelgeSemasi.nullable() });
export type LogoBelgeAyrintisiCevabi = z.output<typeof logoBelgeAyrintisiCevabi>;
export const siparisinLogoEksigiParametresi = z.object({ tur: z.enum(LOGO_OTOMATIK_ALMA_TURLERI), siparisId: z.coerce.number<number>().int().positive().max(2147483647) });
// Sipariş olduktan sonra Logo'da değişen yer. ref: Logo satır kaydı, başlıkta null. "satir" alanında yeni: eklendi, silindi ya da iptal;
// "durum" alanında yeni: oneri (belge Logo'da öneriye döndü).
export const LOGO_FARK_ALANLARI = ['durum', 'firma', 'para', 'malzeme', 'miktar', 'fiyat', 'termin', 'satir'] as const;
export const logoSiparisFarkiSemasi = z.object({
  ref: z.number().int().positive().nullable(), kod: z.string().nullable(), alan: z.enum(LOGO_FARK_ALANLARI), eski: z.string().nullable(), yeni: z.string().nullable(),
});
export type LogoSiparisFarki = z.output<typeof logoSiparisFarkiSemasi>;
export const siparisinLogoEksigiCevabi = z.object({
  // Logo'daki son hali siparişten farklıysa; iptal: Logo'da iptal ya da silindi ama CORE siparişi iptal edilemedi (nedeni). okuma: "Gördüm"
  // komutu bu anı geri gönderir, arada yeniden değiştiyse reddedilir.
  fark: z.object({
    logoKayitNo: z.number().int().positive(), logoNo: z.string(), okuma: z.string(), iptal: z.string().nullable(),
    // Birim fiyatların dövizi; dövizin kendisi değiştiyse farkın 'para' satırı eskisini ve yenisini taşır.
    paraBirimi: z.string().nullable(), farklar: z.array(logoSiparisFarkiSemasi),
  }).nullable(),
  // Açılmış siparişe girmemiş Logo satırları; sipariş Logo'dan alınmadıysa ya da eksiği yoksa null.
  eksik: z.object({ logoKayitNo: z.number().int().positive(), logoNo: z.string(), paraBirimi: z.string().nullable(), ozet: logoEksigiSemasi, nedenler: z.array(z.string()), satirlar: z.array(logoAynaKalemi) }).nullable(),
});
export type SiparisinLogoEksigiCevabi = z.output<typeof siparisinLogoEksigiCevabi>;
export const logoFarkGorulduGovdesi = z.object({ okuma: z.string().min(1).max(40) });
export type LogoFarkGorulduYazimi = z.output<typeof logoFarkGorulduGovdesi>;

// Çift sayım şüphesi: kişi belgeyi aynı firmanın CORE siparişine bağlar ya da yeni sipariş olarak alır.
export const logoBagAdaylariCevabi = z.object({
  adaylar: z.array(z.object({ siparisId: z.number().int().positive(), no: z.string(), tarih: tarihSemasi, aciklama: z.string().nullable() })),
});
export type LogoBagAdaylariCevabi = z.output<typeof logoBagAdaylariCevabi>;
export const logoVarOlanaBaglaGovdesi = z.object({ siparisId: z.number().int().positive().max(2147483647) });
export type LogoVarOlanaBaglaYazimi = z.output<typeof logoVarOlanaBaglaGovdesi>;
export const logoVarOlanaBaglaCevabi = z.object({ coreId: z.number().int().positive(), coreNo: z.string() });
export type LogoVarOlanaBaglaCevabi = z.output<typeof logoVarOlanaBaglaCevabi>;
