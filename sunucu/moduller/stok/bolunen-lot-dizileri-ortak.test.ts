import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { bolunenLotOrtami } from './bolunen-lot-ortak.test.ts';
import type { Rota } from './malzemesiz-ilk-adim-ortak.test.ts';

export function lotDizileri(t: ReturnType<typeof bolunenLotOrtami>, r: Rota, kanal: 'ret' | 'terminal'): void {
  const OPLAR = [10, 20, 30, 40] as const;
  const sonrasi = (op: number): readonly number[] => OPLAR.filter((o) => o > op);

  for (const sayilan of [0, 10, 20] as const) {
    const an = sayilan === 0 ? 'malzemesi verilmiş' : `OP ${String(sayilan)} sayılmış`;
    test(`${r.ad} rota, ${an}, partilere dağıtılır: her parti kendi lotunu alır, ürün 5 ve 4`, async () => {
      const x = await t.isAc(r, kanal);
      await t.sirayla(x, x.id, OPLAR.filter((o) => o <= sayilan), 9);
      const [p1, p2] = await t.dagit(x, x.id, [5, 4]) as [number, number];
      const hal = sayilan === 0 ? 'ham' : `OP${String(sayilan)}`;
      assert.deepEqual(await t.tablo(x), { [`p1 ${hal}`]: 5, [`p2 ${hal}`]: 4 });
      assert.deepEqual((await t.satirlar(x)).map((y) => y.lot), ['A', 'B']);
      for (const op of sonrasi(sayilan)) { await t.say(x, p1, op, 5); await t.say(x, p2, op, 4); }
      assert.deepEqual(await t.tablo(x), { 'p1 ürün': 5, 'p2 ürün': 4 });
    });
    test(`${r.ad} rota, ${an}, parti yeniden dağıtılır: parça üç partinin lotunda`, async () => {
      const x = await t.isAc(r, kanal);
      await t.sirayla(x, x.id, OPLAR.filter((o) => o <= sayilan), 9);
      const [p1, p2] = await t.dagit(x, x.id, [5, 4]) as [number, number];
      const [q1, q2] = await t.dagit(x, p1, [3, 2], 'q') as [number, number];
      for (const [e, n] of [[q2, 2], [p2, 4], [q1, 3]] as const) await t.sirayla(x, e, sonrasi(sayilan), n);
      assert.deepEqual(await t.tablo(x), { 'q1 ürün': 3, 'q2 ürün': 2, 'p2 ürün': 4 });
    });
    test(`${r.ad} rota, ${an}, kol ayrılır ve son operasyonda katılır: kolun parçası kendi lotunda`, async () => {
      const x = await t.isAc(r, kanal);
      await t.sirayla(x, x.id, OPLAR.filter((o) => o <= sayilan), 9);
      const kol = await t.kolAyir(x, x.id, sayilan / 10 + 1, 4, 40);
      const hal = sayilan === 0 ? 'ham' : `OP${String(sayilan)}`;
      assert.deepEqual(await t.tablo(x), { [`ana ${hal}`]: 5, [`kol ${hal}`]: 4 });
      await t.sirayla(x, kol, sonrasi(sayilan).filter((o) => o < 40), 4);
      await t.sirayla(x, x.id, sonrasi(sayilan).filter((o) => o < 40), 5);
      assert.deepEqual(await t.tablo(x), { 'ana OP30': 5, 'kol OP30': 4 });
    });
    test(`${r.ad} rota, ${an}, ayrılan kol iptal edilir: parçası ana işin lotuna döner`, async () => {
      const x = await t.isAc(r, kanal);
      await t.sirayla(x, x.id, OPLAR.filter((o) => o <= sayilan), 9);
      const kol = await t.kolAyir(x, x.id, sayilan / 10 + 1, 4, 40);
      await t.olay(x, 'iptal', () => t.iptal(kol));
      assert.deepEqual(await t.tablo(x), { [`ana ${sayilan === 0 ? 'ham' : `OP${String(sayilan)}`}`]: 9 });
      await t.sirayla(x, x.id, sonrasi(sayilan), 9);
      assert.deepEqual(await t.tablo(x), { 'ana ürün': 9 });
    });
  }
}
