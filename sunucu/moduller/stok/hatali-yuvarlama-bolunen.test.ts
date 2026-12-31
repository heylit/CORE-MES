import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { type Adim, yuvarlamaOrtami } from './hatali-yuvarlama-ortak.test.ts';

describe('5728: yuvarlama, takılan malzeme ve bölünmüş iş', { timeout: 280_000 }, () => {
  const { t, ihtiyac, partisi, uygula } = yuvarlamaOrtami('stok_hatali_yuvarlama_b');
  // Takılan malzemenin kesri asıl malzemeninkinden farklıdır.
  for (const [a, b] of [['5', '0.0175'], ['1.3333', '1'], ['1.3333', '0.7077']] as const) test(`takılan malzeme: ${a} ve ${b} kg`, async () => {
    for (const az of [0, 1]) {
      t.kanalSec('ret');
      const x = await t.kur({ adet: 9, stok: (ihtiyac(9, a) / 1000).toFixed(3), adimlar: [{ op: 10, ham: a }, { op: 20, ikinci: b }, { op: 30 }] });
      const duran = Math.round(await t.toplam(x.ikinci) * 1000);
      const c = await t.istek('yonetici', 'POST', '/stok/cikis', { malzemeId: x.ikinci, konumId: x.konum, partiId: await partisi(x.ikinci), miktar: ((duran - ihtiyac(9, b) + az) / 1000).toFixed(3), cikisNedeni: 'diger', aciklama: 'ORN', uretimEmriId: x.id });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      await t.say(x.id, 9);
      const r = await uygula(x.id, x.ikinci, [{ ayir: 1 }, { ayir: 1 }, { say: 6 }]);
      assert.equal(r.uyari.length > 0, az === 1, JSON.stringify([az, r]));
    }
  });

  // Partilere aşağı yuvarlanarak bölünür: bir binde kardeşte fazla durabilir.
  for (const elle of [null, '4']) for (const karar of elle === null ? [null, 'red', 'rework', 'hurda'] as const : [null, 'rework', 'hurda'] as const) for (const once of [0, 1]) test(`bölünmüş iş, ${elle === null ? '' : 'bir kısmı elle verilmiş, '}${karar ?? 'kararsız'}, ${once === 0 ? 'ilk' : 'son'} parti`, async () => {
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
