import { z } from 'zod';
import { tarihSemasi } from '../zaman.ts';

// 4172-6: Logo belge içeriği (talep, irsaliye, fatura; madde 2 a: satış ve satın alma siparişi, teklif); yalnız okur, Logo'ya yazılmaz. Tutarlar (fiyat, satır tutarı, brüt, iskonto, KDV,
// net) yalnız fiyat yetkisi olana dolu gelir; yetkisizde null ve fiyatGorunur false. Kayıt Logo kayıt numarasıyla istenir.
export const LOGO_BELGE_ICERIK_TURLERI = ['talep', 'irsaliye', 'fatura', 'satis-siparisi', 'satin-alma-siparisi', 'teklif'] as const;
export type LogoBelgeIcerikTuru = (typeof LOGO_BELGE_ICERIK_TURLERI)[number];

const tutar = z.string().regex(/^-?\d+(\.\d+)?$/);
export const logoBelgeIcerigiParametresi = z.object({
  tur: z.enum(LOGO_BELGE_ICERIK_TURLERI),
  ref: z.coerce.number().int().positive(),
});
export type LogoBelgeIcerigiParametresi = z.input<typeof logoBelgeIcerigiParametresi>;

export const logoBelgeIcerikSatiri = z.object({
  logoKayitNo: z.number().int().positive(),
  kod: z.string().nullable(),
  ad: z.string().nullable(),
  miktar: tutar,
  birim: z.string().nullable(),
  fiyat: tutar.nullable(),
  // 4464: sipariş ve teklif satırında belge dövizindeki birim fiyat (PRPRICE), türü (PRCURR) ve satır kuru (TRRATE); fiyat (PRICE) yerel paradadır.
  dovizFiyati: tutar.nullable().optional(),
  dovizTuru: z.number().int().nullable().optional(),
  satirKuru: tutar.nullable().optional(),
  tutar: tutar.nullable(),
  kdvOrani: tutar.nullable(),
  karsilanan: tutar.nullable(),
  siparisNo: z.string().nullable(),
  // 4552: yalnız talep satırında, satırın açıklaması; eski yardımcıda yok.
  aciklama: z.string().nullable().optional(),
  // 4667: yalnız talep satırında, Logo satır türü (0 malzeme, 4 hizmet; başkası kodsuz gelir). null: tür okunamadı (eski yardımcı).
  satirTuru: z.number().int().nullable().optional(),
});
export const logoBelgeIcerigi = z.object({
  tur: z.enum(LOGO_BELGE_ICERIK_TURLERI),
  logoKayitNo: z.number().int().positive(),
  no: z.string().nullable(),
  belgeNo: z.string().nullable(),
  tarih: tarihSemasi.nullable(),
  iptal: z.boolean(),
  cariKodu: z.string().nullable(),
  cariAdi: z.string().nullable(),
  odemePlani: z.string().nullable(),
  // 4540 (1): yalnız talepte, fişi açan Logo kullanıcısının adı; eski yardımcıda ya da ayarsızda yok/null.
  olusturan: z.string().nullable().optional(),
  projeKodu: z.string().nullable(),
  dovizTuru: z.number().int().nullable(),
  kur: tutar.nullable(),
  brut: tutar.nullable(),
  iskonto: tutar.nullable(),
  kdv: tutar.nullable(),
  net: tutar.nullable(),
  satirlar: z.array(logoBelgeIcerikSatiri),
});
export type LogoBelgeIcerigi = z.output<typeof logoBelgeIcerigi>;
export const logoBelgeIcerigiCevabi = z.object({
  durum: z.enum(['tamam', 'yok', 'kapali', 'ortam-degiskeni-yok', 'hata']),
  ileti: z.string().nullable(),
  fiyatGorunur: z.boolean(),
  belge: logoBelgeIcerigi.nullable(),
});
export type LogoBelgeIcerigiCevabi = z.output<typeof logoBelgeIcerigiCevabi>;
// Belge aramasındaki "İçeriği gör" yalnız okuma açıkken ve köprü tanımlıyken çizilir; yalnız ayar okunur.
export const logoBelgeIcerigiDurumuCevabi = z.object({ acik: z.boolean() });
export type LogoBelgeIcerigiDurumuCevabi = z.output<typeof logoBelgeIcerigiDurumuCevabi>;
