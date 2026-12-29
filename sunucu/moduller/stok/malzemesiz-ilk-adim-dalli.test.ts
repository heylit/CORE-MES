import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { IKI_DAL, malzemesizIlkAdimOrtami, ONCULLU, type Is, type Rota } from './malzemesiz-ilk-adim-ortak.test.ts';

// 5483: öncüllü ve dallı rotada malzeme dalın ilk operasyonunda yazılı değilse de iş, malzemesi dal başında olan eşiyle aynı stoğu bırakır.
const AYRILAN: Rota = {
  ad: 'ortak baştan ayrılan dallar', malzemesiz: [10],
  adimlar: [{ op: 10, dal: 'A', oncul: [] }, { op: 20, dal: 'A', ham: '5', oncul: [10] }, { op: 30, dal: 'B', ikinci: '2', oncul: [10] }, { op: 40, oncul: [20, 30] }],
};
const GEC: Rota = {
  ad: 'iki dalda da malzeme geç', malzemesiz: [10, 15, 30],
  adimlar: [
    { op: 10, dal: 'A', oncul: [] }, { op: 15, dal: 'A', oncul: [10] }, { op: 20, dal: 'A', ham: '5', oncul: [15] },
    { op: 30, dal: 'B', oncul: [] }, { op: 35, dal: 'B', ikinci: '2', oncul: [30] }, { op: 40, oncul: [20, 35] },
  ],
};
// Dal, ana hatta malzeme girdikten sonra ayrılır; ana hattın parçası dala geçmez.
const YAN_DAL: Rota = {
  ad: 'ana hattan sonra ayrılan dal', malzemesiz: [30],
  adimlar: [{ op: 10, ham: '5', oncul: [] }, { op: 20, oncul: [10] }, { op: 30, dal: 'B', oncul: [10] }, { op: 40, dal: 'B', ikinci: '2', oncul: [30] }, { op: 50, oncul: [20, 40] }],
};
describe('stok: dallı rotada malzemesiz dal başı (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = malzemesizIlkAdimOrtami('stok_malzemesiz_dal_basi');
  const { sayAdim, duzelt, oplar, eslesir, o } = t;
  const sonOp = (r: Rota): number => oplar(r).at(-1)!;
  const urun = async (x: Is): Promise<number> => (await o().sahip.tek<{ m: number }>(
    'SELECT COALESCE(sum(b.miktar), 0)::float8 AS m FROM stok_bakiye b JOIN uretim_emri e ON e.malzeme_no = b.malzeme_id WHERE e.id = $1', [x.id]))!.m;
  const kanalda = async (kanal: 'ret' | 'terminal', fn: () => Promise<unknown>): Promise<void> => { t.kanalSec(kanal); try { await fn(); } finally { t.kanalSec('ret'); } };

  for (const rota of [ONCULLU, IKI_DAL, AYRILAN, GEC, YAN_DAL]) {
    for (const kanal of ['ret', 'terminal'] as const) test(`${rota.ad}: parça parça sayım ve azaltma (${kanal})`, () => kanalda(kanal, () => eslesir(rota, '100', [
      ...oplar(rota).filter((op) => op < sonOp(rota)).map((op) => (y: Is) => sayAdim(y, op, [4, 5])), (y) => duzelt(y, 20, -2), (y) => sayAdim(y, sonOp(rota), [4, 3]),
    ])));
    test(`${rota.ad}: malzeme operasyonunda hurda`, async () => { await eslesir(rota, '100', oplar(rota).map((op) => (y: Is) => sayAdim(y, op, [op === 20 || op === sonOp(rota) ? 8 : 9], op === 20 ? 1 : 0))); });
    test(`${rota.ad}: 20 kg önceden elle verilmiş`, async () => { await eslesir(rota, '100', [async (y) => { await t.verildi(y, '20'); }, ...oplar(rota).map((op) => (y: Is) => sayAdim(y, op, [4, 5]))]); });
    // Kol kendi parçasını, iş kalanını sayar; birleşen iş malzemeyi bir kez kullanmış olur.
    for (const [i, op] of oplar(rota).filter((p) => p < sonOp(rota)).entries()) test(`${rota.ad}: OP ${String(op)} öncesinden kol ayrılır`, async () => {
      const x = await t.isAc(rota, '100', false), kol = await t.kolAyir(x.id, i + 1, 4, sonOp(rota));
      const kolda = new Set((await o().sahip.sorgu<{ n: number }>('SELECT op_no AS n FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [kol])).map((a) => a.n));
      for (const p of oplar(rota)) {
        if (kolda.has(p)) await sayAdim(x, p, [4], 0, kol);
        await sayAdim(x, p, [kolda.has(p) ? 5 : 9]);
      }
      assert.deepEqual([await t.toplam(x.ham), await t.toplam(x.ikinci), await urun(x)], [55, 0, 9]);
    });
  }
});
