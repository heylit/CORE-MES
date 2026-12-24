import type { Db } from '#cekirdek/db.ts';
import { ACIK_EMIR_DURUMLARI, type EmirDurumu } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { emirDurumlari } from '../../uretim-emirleri/disari.ts';
import { binde, geriCevirmeSinirlari, sartliHareketPaylari } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { emirAilesi, emirleriyle } from './kol-emri.ts';

// 4989: sayı düşünce geri çevrilecek parçanın satır satır üst sınırları (geriCevirmeSinirlari). Aynı lotun satırları kalite durumuna göre ayrıdır ve
// lot birden çok emrin olabilir; payı satırın hareketleri söyler, emri yazılmamış çıkış da hesaptadır (4835). Tek satırda seçim olmadığından okunmaz.
export async function geriCevirmePaylari<T extends { partiId: number | null; kaliteDurumu: KaliteDurumu; serbest: string }>(
  db: Db, yer: { malzemeId: number; konumId: number; statuId: number | null }, uretimEmriId: number, satirlar: readonly T[],
): Promise<((satir: T) => bigint)[]> {
  if (satirlar.length < 2) return [];
  const hareketler = await emirleriyle(db, await sorgular.konumdakiPartiHareketleri(db, { ...yer, partiler: satirlar.flatMap((x) => (x.partiId === null ? [] : [x.partiId])) }));
  const emirler = [...new Set([uretimEmriId, ...hareketler.flatMap((x) => (x.uretimEmriId === null ? [] : [x.uretimEmriId]))])];
  const durumlar = await emirDurumlari(db, emirler);
  const { ustleri } = await emirAilesi(db, emirler);
  const kapali = new Set(emirler.filter((id) => !(ACIK_EMIR_DURUMLARI as readonly (EmirDurumu | undefined)[]).includes(durumlar.get(id))));
  const paylar = new Map(satirlar.map((s) => [s, sartliHareketPaylari(
    hareketler.filter((h) => h.partiId === s.partiId && h.kaliteDurumu === s.kaliteDurumu).map((h) => ({ emirId: h.uretimEmriId, miktar: binde(h.miktar) })), kapali, ustleri).kesin] as const));
  return geriCevirmeSinirlari(uretimEmriId, ustleri(uretimEmriId), (s) => ({ serbest: binde(s.serbest), kesin: paylar.get(s)! }));
}
