import type { Db } from '#cekirdek/db.ts';

// 4760: devreye alırken "girme" denen bitmiş parça, emir başına adet. Parça başka yolla kayıtlıdır ya da sevk edilmiştir; emrin üretim girişi
// olarak bir daha girmez. Kararı SmartES modülü tutar (bağ `sunucu/kablolama/stok.ts`).
export type GirmeyenBitmisCozucusu = (db: Db, emirIdleri: readonly number[]) => Promise<ReadonlyMap<number, number>>;
let cozucu: GirmeyenBitmisCozucusu | null = null;
export function girmeyenBitmisCozucusuKaydet(c: GirmeyenBitmisCozucusu | null): void { cozucu = c; }
export const girmeyenBitmisler: GirmeyenBitmisCozucusu = async (db, emirIdleri) => (cozucu === null || emirIdleri.length === 0 ? new Map() : cozucu(db, emirIdleri));
export const girmeyenBitmis = async (db: Db, emirId: number): Promise<number> => (await girmeyenBitmisler(db, [emirId])).get(emirId) ?? 0;
