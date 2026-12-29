import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { bekleyendekiSartli } from '../gecen-karar-kurallar.ts';
import { binde } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';

// 5538: işin, kararını bekleyen parçasının önceki operasyonda şartlı kabul edilmiş kadarı.
export async function bekleyenSartli(db: Db, { malzemeId, statuId }: { malzemeId: number; statuId: number | null }, uretimEmriId: number): Promise<bigint> {
  const uc = (statu: number | null, kalite: KaliteDurumu | null) => (kalite === null ? null : { statuId: statu, kalite });
  const hareketler = (await sorgular.bekleyenHareketleri(db, malzemeId, [uretimEmriId]))
    .map((h) => ({ nereden: uc(h.nStatu, h.nKalite), nereye: uc(h.hStatu, h.hKalite), miktar: binde(h.miktar), sartliGeldi: h.sartliGeldi, giris: h.giris }));
  return bekleyendekiSartli(hareketler).get(statuId) ?? 0n;
}
