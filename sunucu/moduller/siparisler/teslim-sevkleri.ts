import type { Db } from '#cekirdek/db.ts';

// 4324 a (D1): müşteri siparişi teslim performansı. Fiili sevk depo çıkışıdır (sevkiyat); ürün çıkışı emrin satırına ve takvim satırına,
// sipariş kalemi çıkışı kendi satırına bağlanır. Sevkiyat ve üretim emirleri siparişleri ithal eder; okuma çözücüyle gelir (kablolama.ts).
// kalemId: sevkiyattaki kalem. emirden: üretim emrinin ürünü; değilse doğrudan sipariş kalemi.
export interface TeslimSevki { kalemId: number; satirId: number; takvimId: number | null; adet: string; gun: string; zaman: string; emirden: boolean }
export type TeslimSevkiCozucusu = (db: Db, satirIdleri: readonly number[]) => Promise<TeslimSevki[]>;

let cozucu: TeslimSevkiCozucusu | null = null;
export function teslimSevkiCozucusuKaydet(c: TeslimSevkiCozucusu | null): void { cozucu = c; }
// 4895: adedin alt sınırı aynı depo çıkışlarından okunur.
export async function teslimSevkleriniOku(db: Db, satirIdleri: readonly number[]): Promise<TeslimSevki[]> {
  if (cozucu === null) throw new Error('Siparişin depo çıkışları için sevk çözücüsü kayıtlı değil (kablolama.ts).');
  return cozucu(db, satirIdleri);
}
