import { z } from 'zod';
import { AZAMI_OEE_GUNU } from './oee.ts';

// 4717: Raporlar'ın oranları ve adetleri OEE ile aynı kayıttan (üretim sayımı ve makine kullanımı) sunucuda hesaplanır. Kayıt terminalden,
// SmartES'ten ya da elle gelmiş olabilir. Veri yoksa null; sıfır uydurulmaz.
const GUN_MS = 86_400_000;
const metin = z.string().trim().min(1).max(100);

export const raporSorgusu = z.object({
  // Gün satırlarının sınırları (epoch ms, virgülle, artan): ilk sınır aralığın başı, son sınır sonudur. Sınırı ekran verir, çünkü gece
  // yarısını geçen vardiyanın tamamı başladığı günün satırındadır ve duruş satırları aynı sınırla ekranda toplanır.
  sinirlar: z.string().regex(/^\d{12,13}(,\d{12,13})+$/, 'Rapor aralığı geçersiz.').transform((m) => m.split(',').map(Number))
    .refine((l) => l.every((x, i) => i === 0 || x > l[i - 1]!), 'Rapor aralığı geçersiz.')
    .refine((l) => l.length - 1 <= AZAMI_OEE_GUNU && l.at(-1)! - l[0]! <= AZAMI_OEE_GUNU * GUN_MS, `En çok ${AZAMI_OEE_GUNU} gün okunur.`),
  // İş merkezi ve istasyon koduyla, vardiya adıyla süzülür (Raporlar'ın süzgeçleri).
  isMerkezi: metin.optional(), istasyon: metin.optional(), vardiya: metin.optional(),
});
export type RaporSorgusu = z.output<typeof raporSorgusu>;

const oran = z.number().nullable();
const raporOlcusu = z.object({
  // Dakika; oranlar OEE'nindir (vardiya içi). planliDk: makinenin takvimi yoksa null.
  planliDk: z.number().nullable(), calismaDk: z.number(),
  kullanilabilirlik: oran, performans: oran, kalite: oran, oee: oran,
  // Pencerede sayılan bütün adet, vardiya dışı ve makinesiz istasyon dahil. Hurda kalite reddini de içerir. Düzeltme eksi olabilir.
  saglam: z.number().int(), hurda: z.number().int(),
});
const hurdaSatiri = z.object({ ad: z.string(), adet: z.number().int().positive() });

export const raporCevabi = z.object({
  tesis: raporOlcusu,
  // Süzgece uyan makinelerden vardiyası girilmemiş olanlar (kod): oranlara girmez, ekran adıyla söyler; adetleri sayılır.
  vardiyasizMakineler: z.array(z.string()),
  // sinirlar'ın sırasıyla, her gün satırı için bir tane.
  gunler: z.array(raporOlcusu),
  // Kişinin kapsamındaki ve süzgece uyan bütün istasyonlar; kaydı olmayan da gelir.
  istasyonlar: z.array(raporOlcusu.extend({ kod: z.string() })),
  // Çoktan aza.
  hurdaNedenleri: z.array(hurdaSatiri), hurdaParcalari: z.array(hurdaSatiri),
});
export type RaporOlcusu = z.output<typeof raporOlcusu>;
export type RaporCevabi = z.output<typeof raporCevabi>;
