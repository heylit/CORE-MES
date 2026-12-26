import { describe, test } from 'node:test';
import { DALLI, karsilastir, kismiKararOrtami, type Dizilis } from './kismi-karar-dalli-ortak.test.ts';

const DIZILER: Dizilis[] = [
  { ad: 'dallı, OP 30 kabul edilmiş, OP 50', rota: DALLI, once: async (t, e) => { await t.adimiSay(e, (await t.adimi(e, 10)).id, 4); await t.hepsi(e, 30, 'kabul'); }, op: 50, kayitOp: 50, birlesme: null },
  { ad: 'dallı, OP 10 ve OP 30 kabul edilmiş, OP 50', rota: DALLI, once: async (t, e) => { await t.hepsi(e, 10, 'kabul'); await t.hepsi(e, 30, 'kabul'); }, op: 50, kayitOp: 50, birlesme: null },
  { ad: 'dallı, OP 10 reworkten sonra yeniden', rota: DALLI, once: (t, e) => t.hepsi(e, 10, 'rework'), op: 'tekrar', kayitOp: 10, birlesme: 50 },
  { ad: 'dallı, OP 10 iki reworkten sonra yeniden', rota: DALLI, once: async (t, e) => { await t.hepsi(e, 10, 'rework'); await t.hepsi(e, 'tekrar', 'rework'); }, op: 'tekrar', kayitOp: 10, birlesme: 50 },
];
describe('5181 dallı işte kısmi karar (gerçek PostgreSQL)', () => {
  const t = kismiKararOrtami('stok_kismi_karar_dalli');
  for (const d of DIZILER) for (const [bir, kalan] of [['rework', 'rework'], ['kabul', 'hurda'], ['hurda', 'kabul']] as const)
    test(`${d.ad}: bire ${bir}, üçe ${kalan}; baştan ayrı girilmişle aynı`, () => karsilastir(t, d, bir, kalan));
});
