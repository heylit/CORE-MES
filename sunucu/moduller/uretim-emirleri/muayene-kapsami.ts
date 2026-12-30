import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { BIZDE_MUAYENE_TERMINALDE } from '#paylasilan/kaynakta-muayene.ts';
import { bizdeMuayeneMi } from './kurallar.ts';

// 5526: bizdeki muayeneyi yalnız Kalite Merkezi'nin kararı başlatır, sayar ve bitirir. Karar aynı üretim komutlarını kullanır; kapsam
// yalnız o adım için, yalnız kararın kendi işlemi boyunca açıktır.
const kapsamlar = new WeakMap<Db, number>();
export async function muayeneKarariyla<T>(db: Db, isEmriId: number, is: () => Promise<T>): Promise<T> {
  const onceki = kapsamlar.get(db);
  kapsamlar.set(db, isEmriId);
  try {
    return await is();
  } finally {
    if (onceki === undefined) kapsamlar.delete(db);
    else kapsamlar.set(db, onceki);
  }
}
export const muayeneKararindaMi = (db: Db, isEmriId: number | null): boolean => isEmriId !== null && kapsamlar.get(db) === isEmriId;

export function terminaldeMuayeneyiReddet(db: Db, adim: (Parameters<typeof bizdeMuayeneMi>[0] & { id: number }) | null): void {
  if (adim !== null && bizdeMuayeneMi(adim) && !muayeneKararindaMi(db, adim.id)) throw cakisma(BIZDE_MUAYENE_TERMINALDE);
}
