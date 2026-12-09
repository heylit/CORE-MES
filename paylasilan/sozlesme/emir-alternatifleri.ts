import { z } from 'zod';
import { ondalikMetinSemasi } from '../ondalik.ts';
import { surumSemasi } from '../surum.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';

// 4280 D4: Üretim emrinde alternatif malzeme seçimi. Emrin hammadde bileşenleri, her birinin üretimdeki alternatifleri (koşul sonucu,
// müşteri onayları ve kalanları) ve emirdeki ikame. Miktarlar ana kartın stok biriminde ondalık metindir; sınırsızda null.
export const EMIR_KOSUL_SONUCLARI = ['gecer', 'onay-ister', 'belirsiz', 'gecmez'] as const;

export const emirAlternatifOnayi = z.object({
  id: z.number().int(),
  onayNo: z.string(),
  firmaAd: z.string(),
  baslangic: tarihSemasi,
  bitis: tarihSemasi.nullable(),
  kalan: ondalikMetinSemasi.nullable(),
  // Bu emirde geçersizlik nedeni (iptal, başka müşteri, süre, kalan yetmez); geçerliyse null.
  neden: z.string().nullable(),
  ozetDegisti: z.boolean(),
});
export const emirAlternatifSecenegi = z.object({
  no: z.number().int(),
  kod: z.string().nullable(),
  ad: z.string().nullable(),
  setId: z.number().int().nullable(),
  setAdi: z.string().nullable(),
  // Set dışı kartta (eşdeğer, tek tek eklenen, kuraldan gelen) koşul yoktur: null.
  kosul: z.object({ sonuc: z.enum(EMIR_KOSUL_SONUCLARI), nedenler: z.array(z.string()) }).nullable(),
  ekIslem: z.string().nullable(),
  onaylar: z.array(emirAlternatifOnayi),
  // Seçilemezse nedeni (koşul dışı, kart onaylı değil, birim farklı, set sınırı); seçilebilirse null.
  engel: z.string().nullable(),
  // D6a UE-ALT-12: mamulün onaylı ya da şartlı PPAP'ı var ve bu seçenek müşteri onayına dayanmıyor; seçim teyit ister.
  ppap: z.boolean(),
});
export const emirAlternatifBileseni = z.object({
  anaNo: z.number().int(),
  anaKod: z.string(),
  anaAd: z.string().nullable(),
  birim: z.string().nullable(),
  ihtiyac: ondalikMetinSemasi,
  ikame: z.object({
    alternatifNo: z.number().int(),
    kod: z.string(),
    kart: z.string().nullable(),
    kaynak: z.string(),
    zaman: zamanSemasi,
    onayNo: z.string().nullable(),
    miktar: ondalikMetinSemasi.nullable(),
    // Risk r3: bileşen yeniden yazılınca emrin bugünkü ihtiyacı onaydan düşülen miktarı aştı.
    asim: z.boolean(),
    geriAlinir: z.boolean(),
  }).nullable(),
  secenekler: z.array(emirAlternatifSecenegi),
  // D6a UE-ALT-13 (Risk r5): alternatifle sipariş verildi ama bu emrin koşuluna uymadığı için emre bağlanmadı; alternatif stokta.
  satinAlmaUymayan: z.object({ talepNo: z.string(), alternatifKod: z.string(), neden: z.string() }).nullable(),
});
export const emirAlternatifleriCevabi = z.object({
  emirId: z.number().int(),
  surum: z.number().int(),
  acik: z.boolean(),
  bilesenler: z.array(emirAlternatifBileseni),
});
export const emirAlternatifSecGovdesi = z.object({
  anaNo: z.number().int().positive(),
  alternatifNo: z.number().int().positive(),
  onayId: z.number().int().positive().nullable(),
  belirsizKabul: z.boolean().prefault(false),
  kapsamDegistiKabul: z.boolean().prefault(false),
  ppapKabul: z.boolean().prefault(false),
  surum: surumSemasi,
});
export const emirAlternatifGeriAlGovdesi = z.object({ alternatifNo: z.number().int().positive(), surum: surumSemasi });
export const emirAlternatifKomutCevabi = z.object({ surum: z.number().int() });

// D6a iz: alternatif kartının (set) emirlerdeki kullanımı; miktar kalan hesabındaki kullanımdır (Risk q1), yeniden eskiye en çok 200.
export const alternatifKullanimlariSorgusu = z.object({ setId: z.coerce.number().int().positive() });
export const alternatifKullanimlariCevabi = z.object({
  setId: z.number().int(),
  toplam: ondalikMetinSemasi,
  satirlar: z.array(z.object({
    emirId: z.number().int(), emirNo: z.string(), anaKod: z.string(), alternatifKod: z.string(), onayId: z.number().int().nullable(),
    kullanim: ondalikMetinSemasi, kaynak: z.string(), zaman: zamanSemasi,
  })),
});

export type EmirKosulSonucu = (typeof EMIR_KOSUL_SONUCLARI)[number];
export type EmirAlternatifOnayi = z.output<typeof emirAlternatifOnayi>;
export type EmirAlternatifSecenegi = z.output<typeof emirAlternatifSecenegi>;
export type EmirAlternatifBileseni = z.output<typeof emirAlternatifBileseni>;
export type EmirAlternatifleriCevabi = z.output<typeof emirAlternatifleriCevabi>;
export type EmirAlternatifSecGovdesi = z.input<typeof emirAlternatifSecGovdesi>;
export type EmirAlternatifGeriAlGovdesi = z.input<typeof emirAlternatifGeriAlGovdesi>;
export type AlternatifKullanimlariCevabi = z.output<typeof alternatifKullanimlariCevabi>;
