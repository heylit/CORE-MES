import { z } from 'zod';
import { zamanSemasi } from '../zaman.ts';

// Test robotunun sonucu (kart 5110 D4). Paketi hazırlayan makine yazar, sunucu yalnız okur; robot canlıda koşmaz.
const sayi = z.number().int().nonnegative();
export const ROBOT_KARARLARI = ['gecti', 'kaldi', 'denenmedi', 'tamamlanmadi'] as const;
export type RobotKarari = (typeof ROBOT_KARARLARI)[number];
export const DUSEN_ADIM_EN_COK = 50;

const alanlar = {
  ad: z.string().min(1).max(60),
  // Koşunun denediği sürüm; koşu yazmadıysa null.
  commit: z.string().regex(/^[0-9a-f]{7,40}$/).nullable(),
  bitis: zamanSemasi.nullable(),
  karar: z.enum(ROBOT_KARARLARI),
  gecti: sayi, dustu: sayi, araSira: sayi, denenmedi: sayi,
  // Senaryo kopyaları: biten azsa koşu yarıda kalmıştır.
  biten: sayi, beklenen: sayi,
  // "senaryo / adım", aynı adım bir kez; sığmayanlar yalnız `dusenAdim` sayısındadır.
  dusenler: z.array(z.string().max(300)).max(DUSEN_ADIM_EN_COK),
  dusenAdim: sayi,
};
// Hiç adım denemeyen, düşeni olan ya da yarıda kalan koşu "geçti" diyemez: öyle yazan dosya okunmaz.
export const robotKosusuSemasi = z.object(alanlar).refine((k) => k.karar !== 'gecti' || (k.gecti > 0 && k.dustu === 0 && k.beklenen > 0 && k.biten >= k.beklenen), 'Karar sayılarla çelişiyor.');
export const robotSonucuDosyasiSemasi = z.object({ surum: z.literal(1), kosular: z.array(robotKosusuSemasi).min(1).max(20) });

export const robotSonucuCevabi = z.object({
  hal: z.enum(['var', 'yok', 'okunamadi']),
  // Çalışan sürüm; bilinmiyorsa null, o zaman `buSurum` da null.
  calisan: z.string().nullable(),
  kosular: z.array(z.object({ ...alanlar, buSurum: z.boolean().nullable() })),
});

export type RobotKosusu = z.output<typeof robotKosusuSemasi>;
export type RobotSonucuDosyasi = z.output<typeof robotSonucuDosyasiSemasi>;
export type RobotSonucuCevabi = z.output<typeof robotSonucuCevabi>;
