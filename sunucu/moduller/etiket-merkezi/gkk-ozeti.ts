import type { Db } from '#cekirdek/db.ts';
import type { MalzemeGirisOzeti } from './kurallar.ts';

// Kalite Merkezi bu modülle aynı kattadır (ADR 0006): GKK özeti ithalle değil, kablolamadaki bağla gelir. Bağsız süreç GKK'lı etiketi
// basmaz; GKK'sı okunamayan etikete "Bekliyor" yazılmaz.
export type GkkOzetiCozucusu = (db: Db, malKabulSatirIdleri: readonly number[]) => Promise<ReadonlyMap<number, MalzemeGirisOzeti>>;
let gkkOzetiCozucusu: GkkOzetiCozucusu | null = null;
export const gkkOzetiCozucusuKaydet = (c: GkkOzetiCozucusu | null): void => { gkkOzetiCozucusu = c; };
export function gkkOzetleri(db: Db, idler: readonly number[]): Promise<ReadonlyMap<number, MalzemeGirisOzeti>> {
  if (gkkOzetiCozucusu === null) throw new Error('Etiket Merkezi GKK özeti çözücüsü bağlanmamış (kablolama).');
  return gkkOzetiCozucusu(db, idler);
}
