// Sorunlar (kart 5110 D1): sunucunun ve ekranın ortak değerleri. Ekran da değer olarak ithal eder; zod taşımaz.
export const SORUN_TURLERI = ['ekran', 'sunucu', 'takilma', 'kapanma', 'is', 'sayi'] as const;
export const SORUN_DURUMLARI = ['yeni', 'bakiliyor', 'kurulum', 'izleniyor', 'cozuldu', 'geri', 'yok'] as const;
export const SORUN_SUZGECLERI = ['acik', 'geri', 'bekleyen', 'cozuldu', 'hepsi'] as const;
// Kişinin düğmeleri; hangi durumda hangisinin geçtiği sunucu kuralıdır (saglik/sorun/kurallar.ts), ekran `eylemler`i çizer.
export const SORUN_EYLEMLERI = ['bak', 'duzeltildi', 'yok-say', 'yeniden-ac', 'coz', 'surum-evet', 'surum-hayir'] as const;
// Görmüş kişi bu sayıdan çoksa kesin sayı tutulmaz.
export const SORUN_KISI_EN_COK = 50;
export const SORUN_GIDISAT_GUN = 14;
// Geliştirme paketinde gizlenen değerin yerine yazılır.
export const GIZLENDI = '[gizlendi]';

export type SorunTuru = (typeof SORUN_TURLERI)[number];
export type SorunDurumu = (typeof SORUN_DURUMLARI)[number];
export type SorunSuzgeci = (typeof SORUN_SUZGECLERI)[number];
export type SorunEylemi = (typeof SORUN_EYLEMLERI)[number];
