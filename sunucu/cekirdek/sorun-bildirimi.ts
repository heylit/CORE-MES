// Sunucunun kendi hatalarını dinleyene bildirir (5xx cevap, düşen zamanlanmış iş). Çekirdek modül ithal etmez: dinleyiciyi
// kablolama bağlar. Dinleyici cevabı ya da işi bekletmez, kendi hatası yutulur: bildirim asıl hatayı büyütmez.
export interface SunucuHatasi {
  hata: unknown;
  yontem: string;
  // Uç tanımındaki yol kalıbı; adresteki kimlik ve sorgu girmez. Eşleşen uç yoksa null.
  uc: string | null;
  kisiId: number | null;
  // Kişinin ekranda gördüğü istek numarası; günlük satırı bununla bulunur.
  istekKodu: string | null;
}

export interface IsHatasi { ad: string; hata: unknown }

type Dinleyici<T> = (olay: T) => void;

let sunucuDinleyicisi: Dinleyici<SunucuHatasi> | null = null;
let isDinleyicisi: Dinleyici<IsHatasi> | null = null;

export function sunucuHatasiDinle(d: Dinleyici<SunucuHatasi> | null): void { sunucuDinleyicisi = d; }
export function isHatasiDinle(d: Dinleyici<IsHatasi> | null): void { isDinleyicisi = d; }

export function sunucuHatasiniBildir(olay: SunucuHatasi): void {
  try { sunucuDinleyicisi?.(olay); } catch { /* bildirilemeyen hata yine günlüktedir */ }
}
export function isHatasiniBildir(olay: IsHatasi): void {
  try { isDinleyicisi?.(olay); } catch { /* bildirilemeyen hata yine günlüktedir */ }
}

export const ucKalibi = (url: string | undefined): string | null => url?.replace(/^\/api(?=\/)/, '') ?? null;
