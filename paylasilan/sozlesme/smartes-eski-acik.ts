import { z } from 'zod';
import { zamanSemasi } from '../zaman.ts';

// 5424: sürüm kurulurken SmartES'te açık duran, CORE'da kapanmış işler. Kendiliğinden kapanmaz; kişi seçer.
export const SMARTES_ESKI_ACIK_AZAMI = 200;
// CORE'daki hâli. liste-disi: otomatik kipte gönderim listesinden çıkmış (taslağa dönmüş, fasona çevrilmiş, eşlemesi kalkmış).
export const SMARTES_ESKI_ACIK_NEDENLERI = ['bitti', 'iptal', 'silindi', 'liste-disi'] as const;
export const SMARTES_ESKI_ACIK_DURUMLARI = ['bekliyor', 'sirada', 'olmadi'] as const;
export const smartesEskiAcikCevabi = z.object({
  toplam: z.number().int(),
  // Süren çalışmaların SmartES'ten son okunduğu an; okunamadıysa null.
  calismaOkumasi: zamanSemasi.nullable(),
  // En çok SMARTES_ESKI_ACIK_AZAMI satır.
  satirlar: z.array(z.object({
    isEmriId: z.number().int(),
    smartesNo: z.string(),
    // Silinmiş adımda emir ve adım bilinmez.
    emirId: z.number().int().nullable(),
    emirNo: z.string().nullable(),
    opNo: z.number().int().nullable(),
    ad: z.string().nullable(),
    neden: z.enum(SMARTES_ESKI_ACIK_NEDENLERI),
    planli: zamanSemasi.nullable(),
    // SmartES'in son okunan kopyasında; kopyada yoksa null.
    smartesAcik: z.boolean().nullable(),
    calisiyor: z.boolean(),
    durum: z.enum(SMARTES_ESKI_ACIK_DURUMLARI),
    hata: z.string().nullable(),
    sonrakiDeneme: zamanSemasi.nullable(),
  })),
});
export type SmartesEskiAcikCevabi = z.output<typeof smartesEskiAcikCevabi>;
export const smartesEskiAcikKapatGovdesi = z.object({
  isEmirleri: z.array(z.number().int().positive().max(2_147_483_647)).min(1).max(SMARTES_ESKI_ACIK_AZAMI).refine((l) => new Set(l).size === l.length, 'Aynı iş iki kez yazılmış.'),
}).strict();
export type SmartesEskiAcikKapatGovdesi = z.input<typeof smartesEskiAcikKapatGovdesi>;
export const smartesEskiAcikKapatCevabi = z.object({ istenen: z.number().int() });
export type SmartesEskiAcikKapatCevabi = z.output<typeof smartesEskiAcikKapatCevabi>;
