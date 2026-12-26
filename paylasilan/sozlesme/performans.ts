import { z } from 'zod';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';

// Ekranların ve uçların hızı sürüm sürüm (kart 5110 D5).
const sayi = z.number().int().nonnegative();
export const PERFORMANS_TURLERI = ['ekran', 'uc'] as const;
export type PerformansTuru = (typeof PERFORMANS_TURLERI)[number];
// 'az': iki sürümden birinde karşılaştırmaya yetecek ölçü yok. 'yeni': önceki sürümde hiç ölçü yok.
export const HIZ_FARKLARI = ['yavas', 'hizli', 'ayni', 'az', 'yeni'] as const;
export type HizFarki = (typeof HIZ_FARKLARI)[number];

export const performansSurumu = z.object({ commit: z.string().nullable(), yayin: z.string().nullable(), ilkOlcum: zamanSemasi, sonOlcum: zamanSemasi });

export const hizOlcusu = z.object({
  // Süresi ölçülen açılış (önbellekten çizilen girmez) ya da istek sayısı.
  sayi,
  // Ekranda ortanca, uçta isteklerin %95'inin bittiği süre (süre dilimlerinden, yaklaşık). Ölçü yoksa null.
  sureMs: sayi.nullable(),
  // Yalnız uçta: ortalama süre ve istek başına sorgu.
  ortalamaMs: sayi.nullable(),
  sorguIstekBasina: z.number().nonnegative().nullable(),
  // Ekranda açılamayan ya da süresi dolan açılış, uçta sunucu hatası.
  hata: sayi,
  // Yalnız ekranda: açılmadan çıkılan.
  terk: sayi.nullable(),
});
export type HizOlcusu = z.output<typeof hizOlcusu>;

export const hizSatiri = z.object({ yontem: z.string().nullable(), yol: z.string(), fark: z.enum(HIZ_FARKLARI), bu: hizOlcusu, onceki: hizOlcusu.nullable() });
export type HizSatiri = z.output<typeof hizSatiri>;

export const performansSorgusu = z.object({ tur: z.enum(PERFORMANS_TURLERI) });
// Çalışan sürümde ölçülenler, yavaşlayan üstte. `calisan`: bu sürümde henüz ölçü yoksa null.
export const performansCevabi = z.object({ calisan: performansSurumu.nullable(), onceki: performansSurumu.nullable(), satirlar: z.array(hizSatiri) });
export type PerformansCevabi = z.output<typeof performansCevabi>;

export const performansAyrintiSorgusu = z.object({ tur: z.enum(PERFORMANS_TURLERI), yontem: z.string().min(1).max(10).optional(), yol: z.string().min(1).max(300) })
  .refine((s) => (s.tur === 'uc') === (s.yontem !== undefined), 'Uçta yöntem yazılır, ekranda yazılmaz.');
export const performansAyrintisi = z.object({
  // Son 14 gün, eskiden yeniye; ölçü olmayan günde sayı 0, süre null.
  gunler: z.array(z.object({ gun: tarihSemasi, olcu: hizOlcusu })),
  // Son sürümler, yeniden eskiye.
  surumler: z.array(performansSurumu.extend({ olcu: hizOlcusu })),
});
export type PerformansAyrintisi = z.output<typeof performansAyrintisi>;

// Kayıt süresince hiç açılmamış menü sayfaları (kart 5203).
export const acilmayanSayfa = z.object({
  yol: z.string(), ad: z.string(), yer: z.string(), ana: z.boolean(),
  // Kendisi açılmadı ama altındaki bir sayfa açıldı.
  altAcik: z.boolean(),
});
export type AcilmayanSayfa = z.output<typeof acilmayanSayfa>;
export const acilmayanSayfalarCevabi = z.object({
  // Hiç açılış kaydı yoksa null: o durumda satır da yoktur. `tamam`: kayıt saklama süresini (`hedefGun`) doldurdu.
  kayit: z.object({ gun: sayi, hedefGun: sayi, tamam: z.boolean() }).nullable(),
  sayfaSayisi: sayi,
  satirlar: z.array(acilmayanSayfa),
});
export type AcilmayanSayfalarCevabi = z.output<typeof acilmayanSayfalarCevabi>;
