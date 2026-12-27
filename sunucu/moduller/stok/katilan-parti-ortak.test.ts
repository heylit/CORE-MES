import assert from 'node:assert/strict';
import type { DalAdimi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami, type Ayrilan } from './hatali-parca-elle-ortak.test.ts';

// 5206: parti hatalı ayırıp işe katılır, karar sonra gelir. Parça katıldığı işin adına durur; karar onu orada bulur.
export const ROTALAR: Record<'dallı' | 'öncüllü' | 'öncülsüz', readonly DalAdimi[]> = {
  dallı: [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 20, dal: 'A', oncul: [10] }, { op: 25, dal: 'A', oncul: [20] }, { op: 30, dal: 'B', oncul: [], ikinci: '2' }, { op: 50, oncul: [25, 30] }],
  öncüllü: [{ op: 10, oncul: [], ham: '5' }, { op: 20, oncul: [10] }, { op: 25, oncul: [20] }, { op: 50, oncul: [25] }],
  öncülsüz: [{ op: 10, ham: '5' }, { op: 20 }, { op: 25 }, { op: 50 }],
};
export type Rota = keyof typeof ROTALAR;
export const KARARLAR = ['kabul', 'hurda', 'rework'] as const;
export type Karar = (typeof KARARLAR)[number];

export function katilanPartiOrtami(sema: string) {
  const t = hataliElleOrtami(sema);
  type Is = Awaited<ReturnType<typeof t.kur>>;
  const ADET = 6;
  // Parti OP 20'yi sayar, OP 25'te hatalısını ayırır; son adımı bitince ana işe katılır. Ara adımda ayrılan, partinin sonraki adımından önce döner; katılmayı bekletir.
  async function katilan(rota: Rota, parti: number, hatalilar: readonly number[], elle?: string): Promise<{ x: Is; parti: number; h: Ayrilan[] }> {
    const x = await t.kur({ adet: ADET, stok: '30', adimlar: [...ROTALAR[rota]] });
    if (elle !== undefined) await t.verildi(x, elle);
    await t.say(x.id, ADET, 0, 10);
    const k = await t.kolAyir(x.id, 2, parti, 50);
    await t.say(k, parti);
    const h = await t.hataliylaBitir(k, parti - hatalilar.reduce((a, n) => a + n, 0), ...hatalilar);
    await t.kalaniSay(k, parti - hatalilar.reduce((a, n) => a + n, 0));
    return { x, parti: k, h };
  }
  const ayrilan = async (x: Is): Promise<{ e: number; m: number }[]> =>
    t.o().sahip.sorgu('SELECT uretim_emri_id AS e, sum(miktar)::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 GROUP BY 1 HAVING sum(miktar) <> 0 ORDER BY 1', [x.ham]);
  const anaAdimlar = async (x: Is, rota: Rota, adet: number): Promise<void> => {
    for (const op of [20, 25]) await t.say(x.id, adet, 0, op);
    if (rota === 'dallı') await t.say(x.id, ADET, 0, 30);
  };
  const temiz = async (x: Is): Promise<void> => {
    assert.deepEqual(await t.stok(x.ham), {});
    assert.deepEqual(await ayrilan(x), []);
    assert.deepEqual(t.uyarilar.splice(0), []);
  };
  const kararVer = async (h: Ayrilan, k: Karar, adet: number): Promise<void> => {
    assert.equal((await t.karar(h, k)).uyari ?? null, null);
    if (k === 'rework') await t.kalaniSay(h.kol, adet);
  };
  return { t, ADET, katilan, ayrilan, anaAdimlar, temiz, kararVer };
}
