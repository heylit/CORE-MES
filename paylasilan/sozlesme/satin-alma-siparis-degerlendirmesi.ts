import { z } from 'zod';

// 4509: teslim alınan siparişin elle değerlendirmesi. Ölçüt, ad ve ağırlık tek yerdedir: sunucu puanı, ekran pencereyi bu tablodan kurar.
export const SIPARIS_OLCUTLERI = ['fiyat', 'vade', 'termin', 'kalite', 'dfYok'] as const;
export type SiparisOlcutu = (typeof SIPARIS_OLCUTLERI)[number];

export const SIPARIS_OLCUT_AGIRLIKLARI: Readonly<Record<SiparisOlcutu, number>> = { fiyat: 10, vade: 10, termin: 35, kalite: 35, dfYok: 10 };
export const SIPARIS_OLCUT_ADLARI: Readonly<Record<SiparisOlcutu, string>> = {
  fiyat: 'Fiyat', vade: 'Vade', termin: 'Termin', kalite: 'Kalite', dfYok: 'DF yok (düzeltici faaliyet)',
};

// Tedarikçinin anlık puanı son bu kadar aydaki değerlendirilmiş siparişlerden (4513 ile aynı dönem).
export const ANLIK_PUAN_AYI = 12;
export const DEGERLENDIRME_NOTU_SINIRI = 2000;

export const siparisOlcutleri = z.object({
  fiyat: z.boolean(), vade: z.boolean(), termin: z.boolean(), kalite: z.boolean(), dfYok: z.boolean(),
}).strict();
export type SiparisOlcutleri = z.output<typeof siparisOlcutleri>;

// Siparişin değerlendirme durumu (açılış verisinde ve uçta). bekliyor: teslim tamamlandı, değerlendirme yok. kayit: son değerlendirme.
// oneri: pencerenin dolu geldiği değerler (termin ve kalite; diğerleri boş).
export const siparisDegerlendirmesiSemasi = z.object({
  bekliyor: z.boolean(),
  kayit: siparisOlcutleri.extend({
    puan: z.number().int().min(0).max(100), notlar: z.string(), degerlendirenAdi: z.string(), zaman: z.string(), surum: z.number().int(),
  }).nullable(),
  oneri: z.object({ termin: z.boolean().nullable(), kalite: z.boolean().nullable() }),
});
export type SiparisDegerlendirmesi = z.output<typeof siparisDegerlendirmesiSemasi>;

export const siparisDegerlendirGovdesi = z.object({
  olcutler: siparisOlcutleri,
  notlar: z.string().max(DEGERLENDIRME_NOTU_SINIRI),
  // Yeni kayıtta boş; düzeltmede okunan sürüm (aynı anda iki kayıt 409).
  surum: z.number().int().positive().nullable(),
}).strict();
export type SiparisDegerlendirYazimi = z.output<typeof siparisDegerlendirGovdesi>;
export const siparisDegerlendirCevabi = z.object({ puan: z.number().int(), surum: z.number().int() });
export const siparisDegerlendirmeParametresi = z.object({ id: z.coerce.number<number>().int().positive().max(2147483647) });
