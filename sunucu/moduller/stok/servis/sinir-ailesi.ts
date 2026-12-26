import type { Db } from '#cekirdek/db.ts';
import { bolunmeAileleri, bolunmeAilesi } from '../../uretim-emirleri/disari.ts';
import { sinirBirimleri } from '../sinir-kurallar.ts';

// Üçten az üyeli ailede birim değişmez: kol ile üst işinden biri sorulan emirdir.
export async function sinirAilesi(db: Db, uretimEmriId: number, emirler: readonly number[]): Promise<{ emirId: number; birimId: number }[]> {
  const aile = await bolunmeAilesi(db, uretimEmriId);
  return aile.length < 3 ? aile : sinirBirimleri(aile, await bolunmeAileleri(db, [uretimEmriId], true), emirler);
}
