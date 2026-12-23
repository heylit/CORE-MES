import { z } from 'zod';
import { listeCevapSemasi } from '../liste.ts';
import { ondalikMetinSemasi } from '../ondalik.ts';
import { tarihSemasi } from '../zaman.ts';
import { LOGO_OTOMATIK_ALMA_TURLERI, logoAynaKalemi } from './logo.ts';
import { siparisListeSatiriSemasi, siparisListesiSorgusu } from './siparisler.ts';

// 4763 S2: satış siparişleri tek listede. "core" gerçek siparişdir; "logo" eksiği yüzünden henüz sipariş olmamış, ayrılmış CORE numarasıyla
// bekleyen Logo belgesidir (stok, plan ve sevkiyat onu okumaz). Senkron açılmadan önceki tarihli belge listede yoktur, yalnız sayısı gelir.

// Belgede neyin eksik olduğu. satir: kart dışındaki satır eksiği (birim, KDV, siparişe girmeyen kart); eklenecek: eksiği giderilmiş, onaylı
// siparişe eklenmeyi bekleyen satır; diger: yukarıdakilere girmeyen başlık eksiği (döviz gibi; nedenlerde yazar).
export const logoEksigiSemasi = z.object({
  malzeme: z.number().int().nonnegative(),
  satir: z.number().int().nonnegative(),
  eklenecek: z.number().int().nonnegative(),
  fiyat: z.number().int().nonnegative(),
  firma: z.boolean(),
  termin: z.boolean(),
  diger: z.boolean(),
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
export const birlesikSiparisSorgusu = siparisListesiSorgusu.omit({ malzemeNo: true }).extend({ kume: z.enum(SIPARIS_KUMELERI).optional() });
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
// Açılmış siparişe girmemiş Logo satırları; sipariş Logo'dan alınmadıysa ya da eksiği yoksa null.
export const siparisinLogoEksigiCevabi = z.object({
  eksik: z.object({ logoKayitNo: z.number().int().positive(), logoNo: z.string(), paraBirimi: z.string().nullable(), ozet: logoEksigiSemasi, nedenler: z.array(z.string()), satirlar: z.array(logoAynaKalemi) }).nullable(),
});
export type SiparisinLogoEksigiCevabi = z.output<typeof siparisinLogoEksigiCevabi>;
