import { before, describe, test } from 'node:test';
import { dalliElleKabulOrtami } from './dalli-elle-kabul-ortak.test.ts';
import type { Ayrilan } from './hatali-parca-elle-ortak.test.ts';

// 5079: elle malzemeli dallı işin ilk adımı ana işte sayılmış, iş 5 + 4 dağıtılmış; bir partide ikinci adımın iki parçası hatalı ayrılır.
// Karar ne olursa olsun iki parti de durmadan biter, eksi kalmaz.
describe('5079 partide hatalı parça kararı, elle malzemeli dallı iş (gerçek PostgreSQL)', () => {
  const { kanalSec, karar, hataliylaBitir, kurVer, say, dagit, denkMi } = dalliElleKabulOrtami('stok_dalli_elle_parti_karar');
  before(() => { kanalSec('ret'); });
  for (const elle of ['10', '45']) for (const k of ['kabul', 'sartli_kabul', 'rework', 'hurda'] as const) test(`iki parça ${k}, 45 kg'ın ${elle} kg'ı elle`, async () => {
    const x = await kurVer(2, elle, 1);
    const [a, b] = await dagit(x.id, [5, 4]) as [number, number];
    const [h] = await hataliylaBitir(a, 3, 2) as [Ayrilan];
    await karar(h, k);
    if (k === 'rework') { await say(h.kol, 2); await say(h.kol, 2); }
    const kalan = k === 'hurda' ? 3 : 5;
    await say(a, kalan, 0, 40); await say(a, kalan, 0, 60);
    for (const op of [20, 40, 60]) await say(b, 4, 0, op);
    await denkMi(x); await denkMi(x, k === 'hurda' ? 4 : 0, x.ikinci);
  });
});
