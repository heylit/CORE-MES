import { z } from 'zod';
import { BELGE_CC_EN_COK, BELGE_GONDERIM_METIN_EN_UZUN, BELGE_KONU_EN_UZUN } from './belge-eposta-sabitleri.ts';
import { belgeGonderimSatiri } from './bildirim-belge-epostasi.ts';

// 4516 a: satış teklifinin e-postası. Teklif PDF'i istemcide ekrandaki formla çizilir ve yüklenir (sunucuda satış teklifi çizicisi yok);
// alıcı, konu, metin ve CC satın almadaki belge e-postasıyla aynı kurallardan geçer.
const ozet = z.string().regex(/^[0-9a-f]{64}$/);
const ekBilgisi = z.object({ ozet, ad: z.string(), boyut: z.number().int().nonnegative() });
const dosyaAdi = z.string().trim().min(1).max(200);

export const teklifEpostasiSorgusu = z.object({ surumNo: z.coerce.number<number>().int().positive().max(2147483647) });
export const teklifEpostasiHazirligiCevabi = z.object({
  // Sistemden gönderim açık mı ve değilse nedeni; "E-posta programında aç" her durumda kullanılır.
  acik: z.boolean(),
  engel: z.string().nullable(),
  hesapVar: z.boolean(),
  alanAdlari: z.array(z.string()),
  firma: z.string(),
  kime: z.string().nullable(),
  konu: z.string(),
  metin: z.string(),
  cc: z.array(z.string()),
  sablonEkleri: z.array(ekBilgisi),
});
export const teklifEpostasiGovdesi = z.object({
  surumNo: z.number().int().positive().max(2147483647),
  kime: z.string().trim().min(1, 'Kime adresini yazın.').max(254),
  cc: z.array(z.string().trim().max(254)).max(BELGE_CC_EN_COK),
  konu: z.string().trim().min(1, 'Konuyu yazın.').max(BELGE_KONU_EN_UZUN),
  metin: z.string().max(BELGE_GONDERIM_METIN_EN_UZUN),
  // Ekrandaki formun PDF'i; yükleyenin kendi yüklediği içerik olmalı.
  belge: z.object({ ozet, ad: dosyaAdi }).strict(),
  sablonEkleri: z.array(ozet).max(5),
  yuklenenler: z.array(z.object({ ozet, ad: dosyaAdi }).strict()).max(10),
}).strict();
export const teklifEpostasiTaslagiCevabi = z.object({ ad: z.string().min(1).max(255), veri: z.string() });
export const teklifEpostasiGecmisiCevabi = z.object({ gonderimler: z.array(belgeGonderimSatiri) });

export type TeklifEpostasiHazirligiCevabi = z.output<typeof teklifEpostasiHazirligiCevabi>;
export type TeklifEpostasiGovdesi = z.input<typeof teklifEpostasiGovdesi>;
export type TeklifEpostasiTaslagiCevabi = z.output<typeof teklifEpostasiTaslagiCevabi>;
export type TeklifEpostasiGecmisiCevabi = z.output<typeof teklifEpostasiGecmisiCevabi>;
