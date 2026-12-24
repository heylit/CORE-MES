import type { AdimYonetimi } from '../uretim-emirleri/disari.ts';
import type { Kapanma } from './sorgular/devralma/sorgular.ts';

// 4850: CORE'a devralınan emirde SmartES kaydının ne olacağı.
export const ADET_YOK = 'SmartES adedi yok.';
export const OKUMA_KAPALI = 'SmartES okuması ya da sayım aktarımı kapalı; SmartES adedi güncel değil.';
export const ISTASYON_YOK = 'Adımın istasyonu yok; geçmiş üretim yazılamaz.';

// Yazılmadan kapanacak kaydın nedeni; null ise yazılır. Çalışmayı terminal ya da elle giriş sayıyorsa SmartES'in aynı üretimi yazılmaz.
export function kapanmaNedeni(y: AdimYonetimi | null): Kapanma | null {
  if (y === null || !y.devralindi) return null;
  if (y.sayim === 'durdur') return 'devralma';
  return y.sahip === 'terminal' || y.sahip === 'elle' ? 'baska-kanal' : null;
}
// Devralmada duraklatılan işin SmartES'teki duruşu CORE'da zaten duruyordur.
export const hareketKapanmasi = (y: AdimYonetimi | null, tur: string): Kapanma | null =>
  kapanmaNedeni(y) ?? (y?.durakladi === true && (tur === 'ayar' || tur === 'duraklat' || tur === 'durdur') ? 'devralma' : null);

// Kuyruk eşitlendikten sonra ilk kez okunan ama ondan önce başlamış kayıt: adedi eşitlemeden önce üretilmiştir, yalnız sonraki artış yazılır.
export const esitlemedenOnceMi = (y: AdimYonetimi | null, baslangic: Date | null): boolean =>
  y !== null && y.esitlemeAni !== null && baslangic !== null && baslangic < y.esitlemeAni;
// SmartES kaydı alınır mı ve hangi andan sonra başlamış olanlar: null alınmaz.
export function devirSiniri(y: AdimYonetimi, acilis: Date): Date | null {
  if (y.devralindi && y.sayim === 'durdur') return null;
  return y.sinir !== null && y.sinir > acilis ? y.sinir : acilis;
}

// Aynı yöndeki iki adedin ortak kısmı.
export const ortakPay = (a: number, b: number): number => (Math.sign(a) === Math.sign(b) ? Math.sign(a) * Math.min(Math.abs(a), Math.abs(b)) : 0);
