import { before, describe, test } from 'node:test';
import type { DalAdimi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5080: bir mamule birden çok parça işleyen dalda planlamanın böldüğü iş. 9 mamulün 4'ü bölünür; bölünen iş parçasının hepsinin malzemesini
// üstten alır, birleşme durmaz. Veriler uydurmadır.
const rota = (a: number, b: number): DalAdimi[] => [
  { op: 10, dal: 'A', oncul: [], ham: '5', carpan: a }, { op: 20, dal: 'A', oncul: [10], carpan: b }, { op: 40, dal: 'B', oncul: [], ikinci: '2' }, { op: 60, oncul: [20, 40] },
];
describe('5080 çarpanlı dalda planlamanın böldüğü iş (gerçek PostgreSQL)', () => {
  const { kanalSec, kur, say, kolAyir, verildi, denkMi } = hataliElleOrtami('stok_dalli_carpan_bolme');
  before(() => { kanalSec('ret'); });
  for (const [a, b] of [[1, 1], [3, 3], [3, 1], [1, 3]] as const) for (const elle of [null, '45', '10']) for (const kolOnce of [true, false]) {
    if (kolOnce && elle === '10') continue;
    test(`çarpan ${String(a)}, ${String(b)}; ${elle === null ? 'elle malzeme yok' : `45 kg'ın ${elle} kg'ı elle`}; önce ${kolOnce ? 'bölünen iş' : 'ana iş'} sayılır`, async () => {
      const x = await kur({ adimlar: rota(a, b) });
      if (elle !== null) await verildi(x, elle);
      await say(x.id, 9 * a);
      const kol = await kolAyir(x.id, 2, 4, 60);
      if (kolOnce) await say(kol, 4 * b);
      await say(x.id, 5 * b, 0, 20);
      if (!kolOnce) await say(kol, 4 * b);
      await say(x.id, 9, 0, 40); await say(x.id, 9, 0, 60);
      await denkMi(x); await denkMi(x, 0, x.ikinci);
    });
  }
});
