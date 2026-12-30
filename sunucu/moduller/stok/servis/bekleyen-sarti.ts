import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { bekleyendekiSartli, type BekleyeninSartlisi } from '../gecen-karar-kurallar.ts';
import { binde } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';

// 5538: işin, kararını bekleyen parçasının önceki operasyonda şartlı kabul edilmiş kadarı.
export const bekleyenSartli = async (db: Db, hal: { malzemeId: number; statuId: number | null }, emirler: readonly number[]): Promise<bigint> => (await bekleyeninSartlisi(db, hal, emirler)).bekleyen;
export async function bekleyeninSartlisi(db: Db, { malzemeId, statuId }: { malzemeId: number; statuId: number | null }, emirler: readonly number[]): Promise<BekleyeninSartlisi> {
  const uc = (statu: number | null, kalite: KaliteDurumu | null) => (kalite === null ? null : { statuId: statu, kalite });
  const hareketler = (await sorgular.bekleyenHareketleri(db, malzemeId, emirler))
    .map((h) => ({ nereden: uc(h.nStatu, h.nKalite), nereye: uc(h.hStatu, h.hKalite), miktar: binde(h.miktar), sartliGeldi: h.sartliGeldi, giris: h.giris }));
  return bekleyendekiSartli(hareketler)(statuId);
}
