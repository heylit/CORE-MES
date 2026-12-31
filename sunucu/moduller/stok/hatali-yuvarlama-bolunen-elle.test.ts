import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { type Adim, yuvarlamaOrtami } from './hatali-yuvarlama-ortak.test.ts';

describe('5728: yuvarlama, takılan malzeme ve bölünmüş iş, bir kısmı elle verilmiş', { timeout: 280_000 }, () => {
  const { t, uygula } = yuvarlamaOrtami('stok_hatali_yuvarlama_b_e');
  // Partilere aşağı yuvarlanarak bölünür: bir binde kardeşte fazla durabilir.
  for (const elle of ['4'] as (string | null)[]) for (const karar of [null, 'rework', 'hurda'] as const) for (const once of [0, 1]) test(`bölünmüş iş, ${elle === null ? '' : 'bir kısmı elle verilmiş, '}${karar ?? 'kararsız'}, ${once === 0 ? 'ilk' : 'son'} parti`, async () => {
    for (const az of [0, 2]) {
      t.kanalSec('ret');
      const x = await t.kur({ birAdet: '1.3333', adet: 9, stok: az === 0 ? '12' : '11.998' });
      if (elle !== null) await t.verildi(x, elle);
      const [p, q] = await t.dagit(x.id, [5, 4]) as [number, number];
      const adimlar: Adim[] = [{ ayir: 1 }, { ayir: 1 }, ...(karar === null ? [] : [{ karar, kacinci: 0 }]), { say: 2 }], uyari: string[] = [];
      let eksi = 0;
      for (const e of once === 0 ? [p, q] : [q, p]) { const r = await uygula(e, x.ham, e === p ? adimlar : [{ say: 3 }]); uyari.push(...r.uyari); eksi = Math.min(eksi, r.eksi); }
      if (az === 0) assert.deepEqual([uyari, eksi], [[], 0]); else assert.ok(uyari.length > 0, 'azken uyarmalı');
    }
  });
});
