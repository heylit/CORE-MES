import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kararGeriDenemeleri } from './karar-sonrasi-geri-ortak.test.ts';

describe('karardan sonra geri alınan fazla sağlam: dallı, elle verilen malzeme ve çarpan (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  const { t, stok } = kararGeriDenemeleri('stok_karar_geri_dalli_elle', ['dallı'], 'elle');
  // Mamul başına iki parça ve çarpanlı dal: fazla yazılıp geri alınan iş, hiç fazla yazılmamış işle aynı stokta biter.
  for (const [ad, adimlar] of [
    ['mamul başına iki parça', [{ op: 10, dal: 'A', oncul: [], ham: '5', carpan: 2 }, { op: 20, dal: 'A', oncul: [10], carpan: 2 }, { op: 25, dal: 'B', oncul: [], ikinci: '2' }, { op: 30, oncul: [20, 25] }]],
    ['dalın ortasında çarpan', [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 20, dal: 'A', oncul: [10], carpan: 2 }, { op: 25, dal: 'B', oncul: [], ikinci: '2' }, { op: 30, oncul: [20, 25] }]],
  ] as const) for (const op of [20, 30]) for (const k of ['hurda', 'kabul'] as const) test(`${ad}, OP ${String(op)}: ${k}`, async () => {
    const kos = async (fazla: boolean): Promise<unknown> => {
      const x = await t.kur({ adimlar: adimlar.map((a) => ({ ...a, oncul: [...a.oncul] })), adet: 3, stok: '100' });
      const carpan = (n: number): number => { const a = adimlar.find((x) => x.op === n); return a !== undefined && 'carpan' in a ? a.carpan : 1; };
      for (const a of adimlar) if (a.op < op) await t.say(x.id, 3 * carpan(a.op), 0, a.op);
      const tam = 3 * carpan(op);
      await t.basla(x.id, op);
      await t.sayimYaz(x.id, tam - 2);
      const h = await t.hatali(x.id, 1);
      if (fazla) await t.sayimYaz(x.id, 1);
      await t.karar(h, k);
      if (fazla) await t.sayimYaz(x.id, -1);
      await t.bitir(x.id);
      return stok(x);
    };
    const olmasi = await kos(false);
    assert.deepEqual(await kos(true), olmasi);
  });
});
