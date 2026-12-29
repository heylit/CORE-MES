// 5464: işin fason firmasında duran ham maddesi (kullanılabilir, statüsüz). Stok toplamındadır ama rafta değildir: işlere kalan hesaplanırken
// hem toplamdan hem o işin ayrılanından düşer. Katılmış kolun gönderdiği, ayrılanı tutan işe yazılır.
import type { Db } from '#cekirdek/db.ts';
import { emirlerinKatildigi } from '../../uretim-emirleri/disari.ts';
import { binde } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';

export interface FirmadakiHamlar { isin: (malzemeId: number, uretimEmriId: number) => bigint; toplam: (malzemeId: number) => bigint; sahibinin: (malzemeId: number, firmaId: number) => bigint }
export async function firmadakiHamlar(db: Db, malzemeIdler: readonly number[]): Promise<FirmadakiHamlar> {
  const satirlar = await sorgular.firmadakiHamlar(db, [...new Set(malzemeIdler)]);
  const katildigi = await emirlerinKatildigi(db, satirlar.map((s) => s.uretimEmriId));
  const topla = (uygun: (s: (typeof satirlar)[number]) => boolean): bigint => satirlar.filter(uygun).reduce((t, s) => t + binde(s.miktar), 0n);
  return {
    isin: (m, e) => topla((s) => s.malzemeId === m && (katildigi.get(s.uretimEmriId)?.emirId ?? s.uretimEmriId) === e),
    toplam: (m) => topla((s) => s.malzemeId === m),
    sahibinin: (m, f) => topla((s) => s.malzemeId === m && s.sahip === f),
  };
}
