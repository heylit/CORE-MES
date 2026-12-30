import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { DUZ } from './gec-karar-ortak.test.ts';
import { lotDizileri } from './bolunen-lot-dizileri-ortak.test.ts';
import { bolunenLotOrtami } from './bolunen-lot-ortak.test.ts';

describe('5500: bölünen işin lotu da bölünür, düz rota', { timeout: 280_000 }, () => {
  const t = bolunenLotOrtami('stok_bolunen_lot');
  lotDizileri(t, DUZ, 'ret');
  test('düz rota, kol ayrı ilerler: iki iş kendi lotuyla biter', async () => {
    const x = await t.isAc(DUZ, 'ret');
    await t.say(x, x.id, 10, 9);
    const kol = await t.kolAyir(x, x.id, 2, 4, null);
    await t.sirayla(x, kol, [20, 30, 40], 4);
    await t.sirayla(x, x.id, [20, 30, 40], 5);
    assert.deepEqual(await t.tablo(x), { 'ana ürün': 5, 'kol ürün': 4 });
  });
});
