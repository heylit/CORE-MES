import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';

// 5068: bölünmüş dallı işte elle verilen malzemeyle üretilen parça fasona gider ve döner; ilk adımı ana işte, sonraki partide sayılmış
// olabilir, bir mamuldeki parça sayısı dal içinde değişebilir. Veriler uydurmadır.
type Carpan = readonly [number, number, number];
const rota = (birlesme: boolean, c: Carpan, ham = '6'): DalAdimi[] => [
  { op: 5, dal: 'B', oncul: [], ikinci: '2' }, { op: 10, dal: 'A', oncul: [], ham, carpan: c[0] }, { op: 12, dal: 'A', oncul: [10], carpan: c[1] },
  ...(birlesme ? [{ op: 30, oncul: [5, 12] }] : [{ op: 15, dal: 'A', oncul: [12], carpan: c[2] }, { op: 30, oncul: [5, 15] }]),
];

export function dalBolmeDenemeleri(sema: string, birlesme: boolean, elle: string): void {
  const t = fasonOrtami(sema);
  const { o, verildi, say, dagit, isKur, adimi, gidis, donusYazildi, tamamla, firmada, istasyonaAl, elleKalan, denkMi, toplam } = t;
  t.kanaliAyarla('ret');
  const urunIle = async (x: FasonIsi): Promise<FasonIsi> => ({ ...x, k: { ...x.k, ham: (await o().sahip.tek<{ no: number }>('SELECT malzeme_no AS no FROM uretim_emri WHERE id = $1', [x.k.id]))!.no } });
  const topla = (l: [number, number][]): number => Math.round(l.reduce((n, [, m]) => n + m, 0) * 1000) / 1000;

  async function dene(g: { birlesme: boolean; c: Carpan; elle: string; ustte: readonly number[]; ham?: string; partiler?: readonly number[] }): Promise<void> {
    const { partiler = [2, 1], ham = '6' } = g;
    const carpan = (op: number): number => ({ 10: g.c[0], 12: g.c[1], 15: g.c[2] })[op] ?? 1;
    const adet = partiler.reduce((a, b) => a + b, 0);
    const fasonOp = g.birlesme ? 30 : 15;
    const x = await isKur({ adimlar: rota(g.birlesme, g.c, ham), fasonOp, adet, stok: String(adet * Number(ham)) });
    await verildi(x.k, g.elle);
    for (const op of g.ustte) await say(x.k.id, adet * carpan(op), 0, op);
    const kollar = await dagit(x.k.id, [...partiler]);
    for (const [i, id] of kollar.entries()) {
      const n = partiler[i]!;
      for (const op of [5, 10, 12]) if (!g.ustte.includes(op)) await say(id, n * carpan(op), 0, op);
      const y = { ...x, isEmriId: await adimi(id, fasonOp) };
      assert.equal(await gidis(y, n * carpan(fasonOp)), 0, 'partinin bütün parçası taşınır');
      const m = topla(await firmada(y) as [number, number][]);
      assert.ok(Math.abs(m - n * Number(ham)) <= 0.002, `firmada ${String(m)}`);
      await donusYazildi(g.birlesme ? await urunIle(y) : y, n * carpan(fasonOp));
      assert.equal(await tamamla(y), 200);
      assert.deepEqual(await firmada(y), []);
    }
    assert.equal(await elleKalan(x), 0);
    if (g.birlesme) { assert.ok(Math.abs(await toplam(x.k.ham)) <= 0.002); return; }
    await istasyonaAl(x);
    for (const [i, id] of kollar.entries()) await say(id, partiler[i]!, 0, 30);
    await denkMi(x.k);
  }
  const ad = `${birlesme ? 'birleşme' : 'dal içi'} fasonu, 18 kg'ın ${elle} kg'ı elle`;
  for (const ustte of [[], [5], [5, 10], [5, 10, 12]]) test(`${ad}, ana işte sayılan OP ${ustte.join(', ') || 'yok'}: partilerin hepsi gider, döner`, () => dene({ birlesme, c: [1, 1, 1], elle, ustte }));
  for (const [c, ustte] of [[[3, 1, 1], []], [[3, 1, 1], [5, 10]], [[1, 3, 3], [5, 10]], [[1, 3, 3], [5, 10, 12]], [[3, 3, 1], [5, 10]]] as const) {
    test(`${ad}, parça çarpanı ${c.join(', ')}, ana işte sayılan OP ${ustte.join(', ') || 'yok'}`, () => dene({ birlesme, c, elle, ustte }));
  }
}
