import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { bolunenLotOrtami } from './bolunen-lot-ortak.test.ts';
import { DUZ, ONCULLU } from './gec-karar-ortak.test.ts';

// 5500: OP 10'dan geçen 9 parçanın 4'ü başka istasyona gönderilmişken iş 5 ve 4 dağıtılır. Duran 5 parça iki lota orantılı bölünür; hangi sırayla
// sayılıp teslim alınırsa alınsın iş bitince yalnız 5 ve 4 ürün kalır.
describe('5500: bölünen işin parçası iki istasyonda', { timeout: 280_000 }, () => {
  const t = bolunenLotOrtami('stok_bolunen_iki_yer');
  for (const [ad, rota] of [['düz', DUZ], ['öncüllü', ONCULLU]] as const) for (const sira of [['p1', 'al', 'p2'], ['al', 'p1', 'p2'], ['al', 'p2', 'p1'], ['p2', 'al', 'p1'], ['p1', 'p2', 'al'], ['p2', 'p1', 'al'], ['p1', 'geri', 'p2'], ['geri', 'p2', 'p1']]) {
    test(`${ad} rota: ${sira.join(', ')}`, async () => {
      const x = await t.isAc(rota, 'terminal');
      await t.say(x, x.id, 10, 9);
      const g = await t.gonder(x, 4, [x.id]);
      const [p1, p2] = await t.dagit(x, x.id, [5, 4]) as [number, number];
      if (!sira.includes('geri')) await g.tasi([p2]);
      for (const olay of sira) {
        if (olay === 'p1') await t.olcusuzSay(p1, 20, 5);
        else if (olay === 'p2') await t.olcusuzSay(p2, 20, 4);
        else if (olay === 'al') await g.al();
        else assert.equal((await t.istek<object>('operator', 'POST', `/stok/teslimler/${String(g.teslim.id)}/iptal-et`, { surum: g.teslim.surum })).durum, 200);
      }
      assert.deepEqual(await t.tablo(x), { 'p1 OP20': 5, 'p2 OP20': 4 });
      for (const op of [30, 40]) for (const [e, n] of [[p1, 5], [p2, 4]] as const) await t.say(x, e, op, n);
      assert.deepEqual(await t.tablo(x), { 'p1 ürün': 5, 'p2 ürün': 4 });
    });
  }
});
