import { before, describe, test } from 'node:test';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5085: hepsi rework'e ayrılmış iş, rework ya da tekrar adımından partilere dağıtılır. Partinin parçası hammaddeyi bir kez çeker. 9 parça,
// 5 kg/parça. Veriler uydurmadır.
describe('5085 rework gören işin partilere dağıtılması (gerçek PostgreSQL)', () => {
  const { dagit, denkMi, hataliylaKolsuz, kalaniSay, kanalSec, karar, kur, say, verildi } = hataliElleOrtami('stok_hatali_dar_op_dagitim');
  before(() => { kanalSec('ret'); });
  for (const [op, elle, yer] of [
    [10, null, 'rework'], [100, null, 'rework'], [10, '10', 'rework'], [10, '23', 'rework'], [10, '45', 'rework'], [10, null, 'tekrar'], [10, '10', 'tekrar'], [10, '23', 'tekrar'], [10, '45', 'tekrar'], [100, '23', 'tekrar'],
  ] as const) {
    test(`KN-32 OP ${String(op)}, ${yer} adımından dağıtılır, ${elle === null ? 'elle malzeme yok' : `${elle} kg elle`}`, async () => {
      const k = await kur({ adimlar: [{ op, ham: '5' }, { op: 2 * op }, { op: 3 * op }] });
      if (elle !== null) await verildi(k, elle);
      await karar(await hataliylaKolsuz(k.id, 9), 'rework');
      if (yer === 'tekrar') await say(k.id, 9);
      const [a, b] = await dagit(k.id, [4, 5]) as [number, number];
      await kalaniSay(a, 4);
      await kalaniSay(b, 5);
      await denkMi(k);
    });
  }
});
