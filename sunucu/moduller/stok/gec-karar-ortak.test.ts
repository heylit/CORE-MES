import assert from 'node:assert/strict';
import { test } from 'node:test';
import { malzemesizIlkAdimOrtami, type Is, type Rota } from './malzemesiz-ilk-adim-ortak.test.ts';

// 5505, 5507: ana iş ilerledikten sonra karara bağlanan hatalı parça, kendi partisinde ve kararın kalitesiyle sürer. Ürün hiçbir anda sayılan
// parçadan çok olmaz; iş bitince hammadde ve ara hâl kalmaz. Veriler uydurmadır; her dosya kendi veritabanıyla koşar.
export const DUZ: Rota = { ad: 'düz', malzemesiz: [], adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }, { op: 40 }] };
export const ONCULLU: Rota = { ad: 'öncüllü', malzemesiz: [], adimlar: [{ op: 10, ham: '5', oncul: [] }, { op: 20, oncul: [10] }, { op: 30, oncul: [20] }, { op: 40, oncul: [30] }] };
export const DALLI: Rota = {
  ad: 'dallı', malzemesiz: [], adimlar: [{ op: 10, dal: 'A', ham: '5', oncul: [] }, { op: 20, dal: 'A', oncul: [10] }, { op: 25, dal: 'B', ikinci: '2', oncul: [] }, { op: 30, oncul: [20, 25] }],
};
const KANALLAR = ['ret', 'terminal'] as const;
type Urun = { serbest?: number; sartli?: number };
export function gecKararOrtami(sema: string, lotlu: boolean) {
  const t = malzemesizIlkAdimOrtami(sema, { lotlu });
  const isAc = async (r: Rota, kanal: 'ret' | 'terminal'): Promise<Is> => {
    t.kanalSec('ret');
    const x = await t.isAc(r, '45', false);
    t.kanalSec(kanal);
    t.uyarilar.splice(0);
    return x;
  };
  const miktarlaAc = (r: Rota, miktar: string): Promise<Is> => t.isAc(r, miktar, false);
  const malzemesizAc = (r: Rota): Promise<Is> => miktarlaAc(r, '0');
  const urun = async (x: Is, beklenen: Urun): Promise<void> => {
    const satirlar = await t.o().sahip.sorgu<{ k: string; m: number }>(
      `SELECT b.kalite_durumu AS k, sum(b.miktar)::float8 AS m FROM stok_bakiye b JOIN uretim_emri e ON e.malzeme_no = b.malzeme_id WHERE e.id = $1 GROUP BY 1 HAVING sum(b.miktar) <> 0`, [x.id]);
    assert.deepEqual(Object.fromEntries(satirlar.map((s) => [s.k, s.m])), beklenen);
    assert.deepEqual(await t.o().sahip.sorgu('SELECT konum_id, statu_id, kalite_durumu, miktar FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [x.ham]), []);
    assert.deepEqual(t.uyarilar.splice(0), []);
  };
  const bitti = async (x: Is, beklenen: Urun): Promise<void> => { await urun(x, beklenen); await t.denkMi(x); };
  const say = async (id: number, op: number | undefined, adet: number): Promise<void> => t.say(id, adet, 0, op);
  return { ...t, isAc, miktarlaAc, malzemesizAc, urun, bitti, say };
}
// Kabul edilmiş partinin içinde parça yeniden hatalı ayrılır, ana iş biter, karar sonra gelir.
export function icIceDenemeleri(sema: string, lotlu: boolean): void {
  const t = gecKararOrtami(sema, lotlu);
  for (const r of [DUZ, ONCULLU]) for (const kanal of KANALLAR) for (const k of ['kabul', 'sartli_kabul', 'rework', 'hurda'] as const) {
    test(`${r.ad} rota, ${kanal === 'ret' ? 'terminal dışı' : 'terminal'}: iş bitince ${k}, ürün 9 parçadan çok değil`, async () => {
      const x = await t.isAc(r, kanal);
      const [a] = await t.hataliylaBitir(x.id, 7, 2);
      await t.say(x.id, 20, 7);
      await t.karar(a!, 'kabul');
      const [b] = await t.hataliylaBitir(a!.kol, 1, 1);
      await t.kalaniSay(x.id, 8);
      await t.urun(x, { serbest: 8 });
      await t.karar(b!, k);
      await t.urun(x, { serbest: 8 });
      if (k !== 'hurda') await t.kalaniSay(b!.kol, 1);
      await t.bitti(x, k === 'hurda' ? { serbest: 8 } : k === 'sartli_kabul' ? { serbest: 8, sartli: 1 } : { serbest: 9 });
    });
  }
}
