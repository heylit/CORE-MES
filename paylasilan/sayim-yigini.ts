import type { KaliteDurumu } from './sozlesme/stok.ts';

// Sayım satırı gözde malzeme, lot, statü ve kalite başınadır (4997). Hangi satırların birlikte sayılacağını sunucu denetler, ekran
// önceden gösterir; kural bu yüzden ortaktır.
export interface SayimYigini { malzemeId: number; partiId: number | null; statuId: number | null; kaliteDurumu: KaliteDurumu }
export const yiginAnahtari = (x: SayimYigini): string => `${String(x.malzemeId)}:${String(x.partiId ?? '')}:${String(x.statuId ?? '')}:${x.kaliteDurumu}`;
export const serbestYiginMi = (x: Pick<SayimYigini, 'statuId' | 'kaliteDurumu'>): boolean => x.statuId === null && x.kaliteDurumu === 'serbest';

// Etiket parçanın durumunu söylemez: aynı lotun iki durumu, lotu bilinmeyen yığında ise malzemenin bütün yığınları birbirine karışır. İki
// serbest yığın yalnız lotuyla ayrılır ve ayrı ayrı sayılabilir (1279 a).
export const karisirMi = (a: SayimYigini, b: SayimYigini): boolean =>
  a.malzemeId === b.malzemeId && (a.partiId === null || b.partiId === null || a.partiId === b.partiId) && !(serbestYiginMi(a) && serbestYiginMi(b));
// Sayılan yığınla karışabilen dolu yığınlardan aynı kayıtta sayılmamış olanlar.
export function birlikteSayilmayanlar<T extends SayimYigini>(sayilanlar: readonly SayimYigini[], dolular: readonly T[]): T[] {
  const sayilan = new Set(sayilanlar.map(yiginAnahtari));
  return dolular.filter((d) => !sayilan.has(yiginAnahtari(d)) && sayilanlar.some((s) => karisirMi(s, d)));
}
export const karisanVarMi = (s: SayimYigini, dolular: readonly SayimYigini[]): boolean =>
  !serbestYiginMi(s) || dolular.some((d) => yiginAnahtari(d) !== yiginAnahtari(s) && karisirMi(s, d));
// Firmadaki parçanın durumu gidiş ve dönüş fişinden bellidir: bu konumlarda yalnız serbest satır sayılır.
export const yalnizSerbestSayilirMi = (konumTuru: string): boolean => konumTuru === 'fason' || konumTuru === 'yolda';
// Kaydı durduran 409'un nedeni gözün okunduktan sonra değişmesiyse `ayrinti.neden` bunu taşır: ekran yalnız o zaman gözü yeniden açtırır.
export const GOZ_DEGISTI_NEDENI = 'goz_degisti';
