import { describe, test } from 'node:test';
import { DERIN, DUZ, IC_ICE, karsilastir, kismiKararOrtami, type Dizilis } from './kismi-karar-dalli-ortak.test.ts';

const DIZILER: Dizilis[] = [
  { ad: 'iç içe, OP 10 kabul edilmiş, OP 30', rota: IC_ICE, once: (t, e) => t.hepsi(e, 10, 'kabul'), op: 30, kayitOp: 30, birlesme: 50 },
  { ad: 'iç içe, OP 10 kabul edilmiş, OP 40', rota: IC_ICE, once: (t, e) => t.hepsi(e, 10, 'kabul'), op: 40, kayitOp: 40, birlesme: 50 },
  { ad: 'derin, OP 50 dahil üç adım kabul edilmiş, OP 60', rota: DERIN, once: async (t, e) => { await t.adimiSay(e, (await t.adimi(e, 10)).id, 4); for (const op of [20, 30, 50]) await t.hepsi(e, op, 'kabul'); }, op: 60, kayitOp: 60, birlesme: null },
  { ad: 'düz, OP 10 kabul edilmiş, OP 30', rota: DUZ, once: (t, e) => t.hepsi(e, 10, 'kabul'), op: 30, kayitOp: 30, birlesme: 50 },
];
describe('5181 iç içe ve derin dallı işte kısmi karar (gerçek PostgreSQL)', () => {
  const t = kismiKararOrtami('stok_kismi_karar_dalli_ic');
  for (const d of DIZILER) for (const [bir, kalan] of [['rework', 'rework'], ['kabul', 'hurda'], ['hurda', 'kabul']] as const)
    test(`${d.ad}: bire ${bir}, üçe ${kalan}; baştan ayrı girilmişle aynı`, () => karsilastir(t, d, bir, kalan));
});
