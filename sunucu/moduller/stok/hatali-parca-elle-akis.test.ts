import { before, describe, test } from 'node:test';
import { hataliElleOrtami, type Ayrilan } from './hatali-parca-elle-ortak.test.ts';

// 5058: işe elle malzeme verilmişken ayrılan hatalı parça kabul edilir, reworke gider ya da hurda olur. 9 adet, 3 adım, hammadde OP10'da 5 kg
// (stok 45). Ölçü: iş biter, stok sıfıra iner, eksi satır ve ayrılan kalmaz, terminal eksik uyarısı vermez. Veriler uydurmadır.
describe('5058 elle malzeme verilmiş işte hatalı parça: sonraki adımlar, parti ve hurda (gerçek PostgreSQL)', () => {
  const { kanalSec, kur, verildi, dagit, say, denkMi, karar, kalaniSay, hataliylaBitir } = hataliElleOrtami('stok_hatali_elle_akis');

  for (const kanal of ['ret', 'terminal'] as const) describe(`${kanal} kanalı`, () => {
    before(() => { kanalSec(kanal); });

    for (const k of ['kabul', 'rework'] as const) for (const elle of ['45', '10']) test(`K2: hatalı parça OP20'de ayrılır, karar ${k}, elle ${elle} kg`, async () => {
      const x = await kur();
      await verildi(x, elle);
      await say(x.id, 9);
      const [h] = await hataliylaBitir(x.id, 7, 2) as [Ayrilan];
      await karar(h, k);
      await kalaniSay(h.kol, 2);
      await kalaniSay(x.id, 9);
      await denkMi(x);
    });

    for (const elle of ['45', '10']) for (const once of [true, false]) test(`K4: partilere dağıtılmış iş, ilk adım ${once ? 'dağıtmadan önce' : 'partide'}, elle ${elle} kg`, async () => {
      const x = await kur();
      await verildi(x, elle);
      if (once) await say(x.id, 9);
      const [a, b] = await dagit(x.id, [5, 4]) as [number, number];
      const [h] = await hataliylaBitir(a, 3, 2) as [Ayrilan];
      await karar(h, 'kabul');
      await kalaniSay(a, 5); await kalaniSay(b, 4);
      await denkMi(x);
    });

    for (const elle of ['45', '10']) test(`K5: hurda kararı, elle ${elle} kg`, async () => {
      const x = await kur();
      await verildi(x, elle);
      const [h] = await hataliylaBitir(x.id, 7, 2) as [Ayrilan];
      await karar(h, 'hurda');
      await kalaniSay(x.id, 7);
      await denkMi(x);
    });
  });
});
