import type { Db } from '#cekirdek/db.ts';

// 4668: fason iş emrinin verilmiş siparişi ve tedarikçisi satın almadadır (kayıtsız tedarikçide firmaId null, ad teklifte); satın alma bu
// modülü ithal ettiği için bağ kablolamada kurulur. Bağ yoksa (yalnız modül testi) sipariş bilinmez, boş harita döner.
export interface FasonSiparisi { siparisNo: string | null; firmaId: number | null; tedarikciAdi: string | null }
export type FasonSiparisCozucusu = (db: Db, isEmriIdleri: readonly number[]) => Promise<ReadonlyMap<number, FasonSiparisi>>;
let cozucu: FasonSiparisCozucusu | null = null;
export function fasonSiparisCozucusuKaydet(c: FasonSiparisCozucusu | null): FasonSiparisCozucusu | null {
  const onceki = cozucu;
  cozucu = c;
  return onceki;
}
export async function fasonSiparisleri(db: Db, isEmriIdleri: readonly number[]): Promise<ReadonlyMap<number, FasonSiparisi>> {
  return cozucu === null || isEmriIdleri.length === 0 ? new Map() : cozucu(db, isEmriIdleri);
}
