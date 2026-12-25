import { before, describe, test } from 'node:test';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5085: rework adımından partilere dağıtılmış işte partinin tekrar adımında 2 parça yine hatalı çıkar. Partinin tekrar adımı kopyadır, asıl
// hatalı adımı üst iştedir. 9 parça, 5 kg/parça. Veriler uydurmadır.
describe('5085 dağıtılmış partide yeniden hatalı çıkan parça (gerçek PostgreSQL)', () => {
  const { dagit, denkMi, hataliylaBitir, hataliylaKolsuz, kalaniSay, kanalSec, karar, kur, say, verildi } = hataliElleOrtami('stok_hatali_dar_op_parti');
  before(() => { kanalSec('ret'); });
  for (const kanal of ['ret', 'terminal'] as const) for (const [son, elle] of [['rework', null], ['rework', '23'], ['kabul', null], ['hurda', null]] as const) {
    test(`KN-36 ${kanal} kanalı, ${son}, ${elle === null ? 'elle malzeme yok' : `${elle} kg elle`}`, async () => {
      kanalSec(kanal);
      const k = await kur({ adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }] });
      if (elle !== null) await verildi(k, elle);
      await karar(await hataliylaKolsuz(k.id, 9), 'rework');
      const [a, b] = await dagit(k.id, [4, 5]) as [number, number];
      await say(b, 5);
      const h = (await hataliylaBitir(b, 3, 2))[0]!;
      await karar(h, son);
      if (son === 'rework') await kalaniSay(h.kol, 2);
      await kalaniSay(b, son === 'hurda' ? 3 : 5);
      await kalaniSay(a, 4);
      await denkMi(k);
    });
  }
});
