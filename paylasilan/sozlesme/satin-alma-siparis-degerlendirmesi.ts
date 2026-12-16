import { z } from 'zod';
import { DEGERLENDIRME_NOTU_SINIRI } from './siparis-degerlendirme-sabitleri.ts';

// 4509: ölçüt, ad, ağırlık ve sınırlar zodsuz sabit dosyasındadır (ekran da okur); burada yeniden dışa verilir.
export { ANLIK_PUAN_AYI, DEGERLENDIRME_NOTU_SINIRI, SIPARIS_OLCUTLERI, SIPARIS_OLCUT_ADLARI, SIPARIS_OLCUT_AGIRLIKLARI, type SiparisOlcutu } from './siparis-degerlendirme-sabitleri.ts';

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
