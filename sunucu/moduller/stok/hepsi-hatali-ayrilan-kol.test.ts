import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { malzemesizIlkAdimOrtami, type Rota } from './malzemesiz-ilk-adim-ortak.test.ts';

// 5537: önce 2 parça hatalı ayrılır ve kararı bekler, sonra kalan 7'nin hepsi hatalı ayrılıp yeniden işlenir. Tekrar operasyonuna 7 parça girer: ayrılmış
// 2 parça orada işlenmez. Öncüllü rotada da düz rotadaki gibi.
const ROTALAR: readonly Rota[] = [
  { ad: 'düz', malzemesiz: [], adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }] },
  { ad: 'öncüllü', malzemesiz: [], adimlar: [{ op: 10, ham: '5', oncul: [] }, { op: 20, oncul: [10] }, { op: 30, oncul: [20] }] },
];
const DALLI: Rota = { ad: 'dallı', malzemesiz: [], adimlar: [
  { op: 10, dal: 'A', ham: '5', oncul: [] }, { op: 20, dal: 'A', oncul: [10] }, { op: 30, dal: 'A', oncul: [20] }, { op: 40, dal: 'B', oncul: [], ikinci: '2' }, { op: 50, oncul: [30, 40] },
] };
for (const lotlu of [false, true]) describe(`hepsi hatalı ayrılan operasyondan önce ayrılmış parti (üretim lotu ${lotlu ? 'açık' : 'kapalı'})`, { timeout: 300_000 }, () => {
  const t = malzemesizIlkAdimOrtami(lotlu ? 'stok_hepsi_kol_l' : 'stok_hepsi_kol', { lotlu });
  for (const [r, op] of [...ROTALAR.flatMap((q) => [10, 20].map((o) => [q, o] as const)), [DALLI, 10] as const]) test(`${r.ad} rota, OP ${String(op)}: tekrar operasyonunda 7 parça sayılır, 6'sı hatalı ayrılabilir`, async () => {
    t.kanalSec('ret');
    const x = await t.isAc(r, '45', false);
    for (const a of r.adimlar.filter((q) => q.op < op)) await t.say(x.id, 9, 0, a.op);
    const ayrilan = await t.hataliylaKolsuz(x.id, 2), hepsi = await t.hatali(x.id, 7);
    await t.karar(hepsi, 'rework');
    await t.say(x.id, 7);
    await t.basla(x.id);
    const kalan = await t.hatali(x.id, 6);
    await t.bitir(x.id);
    await t.karar(kalan, 'kabul');
    await t.karar(ayrilan, 'kabul');
    await t.kalaniSay(x.id, 9);
    assert.deepEqual((await t.durum(x) as { kart: string; kalite: string; m: number }[]).filter((s) => s.m !== 0 && s.kart !== 'ikinci').map((s) => [s.kart, s.kalite, s.m]), [['ürün', 'serbest', 9]]);
  });
});
