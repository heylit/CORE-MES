import { z } from 'zod';
import { BELGE_CC_EN_COK, BELGE_GONDERIM_METIN_EN_UZUN, BELGE_KONU_EN_UZUN } from './belge-eposta-sabitleri.ts';
import { belgeGonderimSatiri } from './bildirim-belge-epostasi.ts';

// 4425 E5: satın alma belgesinin (Teklif Talep Formu, Satınalma Sipariş Emri) sunucuda üretilen PDF'i. İstemci yalnız tür, talep,
// firma ve gördüğü sürümü yollar (Risk k1); içerik kayıttan okunur.
export const SATIN_ALMA_BELGE_TURLERI = ['teklif-talebi', 'siparis-emri'] as const;
export const satinAlmaBelgesiParametresi = z.object({ id: z.guid(), tur: z.enum(SATIN_ALMA_BELGE_TURLERI) });
export const satinAlmaBelgesiSorgusu = z.object({
  firmaId: z.coerce.number<number>().int().positive().max(2147483647),
  // Verilirse talebin sürümü bu olmalı (pencere açıldıktan sonra değişen kayıt eski belgeyle gitmesin); yoksa güncel hâl.
  surum: z.coerce.number<number>().int().nonnegative().max(2147483647).optional(),
  // 4441 referans 2b: Sipariş Emri'nin arkasına Formlar'daki şartname eklensin mi (sipariş başına seçilir); verilmezse eklenir.
  sartname: z.enum(['evet', 'hayir']).optional(),
});

// --- E6: belge e-postası (gönderim penceresi) -----------------------------------------------------------------------------------
// Kime gövdede yoktur: sunucu firma kartından çözer. Ekler kaynağıyla gelir; içerik istemciden gelmez (yüklenen dosya önce `dosya`
// modülüne yüklenir, burada yalnız özeti).
const ozet = z.string().regex(/^[0-9a-f]{64}$/);
const ekBilgisi = z.object({ ozet, ad: z.string(), boyut: z.number().int().nonnegative() });
export const belgeEpostasiSorgusu = z.object({ firmaId: z.coerce.number<number>().int().positive().max(2147483647) });
export const belgeEpostasiHazirligiCevabi = z.object({
  acik: z.boolean(),
  // Gönderilemiyorsa nedeni (özellik kapalı, hesap yok, firma adresi yok, sipariş yok); gönderilebiliyorsa null.
  engel: z.string().nullable(),
  hesapVar: z.boolean(),
  alanAdlari: z.array(z.string()),
  firma: z.string(),
  kime: z.string().nullable(),
  konu: z.string(),
  metin: z.string(),
  cc: z.array(z.string()),
  belge: z.object({ ad: z.string(), no: z.string(), boyut: z.number().int().nonnegative() }).nullable(),
  // Sipariş Emri'nde Formlar'a yüklenmiş şartname (belge boyutu onsuzdur; seçilirse PDF'in arkasına eklenir); yoksa ya da teklif formunda null.
  sartname: z.object({ ad: z.string(), sayfa: z.number().int().positive(), boyut: z.number().int().nonnegative() }).nullable().optional(),
  surum: z.number().int(),
  sablonEkleri: z.array(ekBilgisi),
  talepDosyalari: z.array(ekBilgisi),
});
export const belgeEpostasiGonderGovdesi = z.object({
  firmaId: z.number().int().positive().max(2147483647),
  surum: z.number().int().nonnegative().max(2147483647),
  cc: z.array(z.string().trim().max(254)).max(BELGE_CC_EN_COK),
  konu: z.string().trim().min(1, 'Konuyu yazın.').max(BELGE_KONU_EN_UZUN),
  metin: z.string().max(BELGE_GONDERIM_METIN_EN_UZUN),
  sablonEkleri: z.array(ozet).max(5),
  talepDosyalari: z.array(ozet).max(20),
  yuklenenler: z.array(z.object({ ozet, ad: z.string().trim().min(1).max(200) }).strict()).max(10),
  // Sipariş Emri PDF'ine şartname eklensin mi; verilmezse eklenir (yüklüyse). Teklif formunda etkisiz.
  sartname: z.boolean().optional(),
}).strict();
export type BelgeEpostasiHazirligiCevabi = z.output<typeof belgeEpostasiHazirligiCevabi>;
export type BelgeEpostasiGonderGovdesi = z.input<typeof belgeEpostasiGonderGovdesi>;
export const belgeEpostasiGecmisiCevabi = z.object({ gonderimler: z.array(belgeGonderimSatiri) });
export type BelgeEpostasiGecmisiCevabi = z.output<typeof belgeEpostasiGecmisiCevabi>;
