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
