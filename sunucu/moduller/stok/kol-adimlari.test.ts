import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { kolAdimlariOrtami } from './kol-adimlari-ortak.test.ts';

// 5022: "Ayrı ilerler" deyince ana işin kalan adımları kola kopyalanır; o adımların malzemesi de (ayrılan ve elle verilen) kola geçer. 9 adet;
// OP10 hammadde (5 kg), OP30 ikinci malzeme (2 kg, stok 18). Kol 5 adetle OP20'de ayrılır, OP30'da katılacaktır. K numaraları kabul maddeleridir.
describe('ayrı ilerleyen kolun sonraki adımlarının malzemesi (gerçek PostgreSQL)', () => {
  const t = kolAdimlariOrtami('stok_kol_adimlari');
  const { kanalSec, kur, dagit, kolAyir, planla, ayrili, kalanlariSay, hazirla, ikisiDenk } = t;

  for (const kanal of ['ret', 'terminal'] as const) describe(`${kanal} kanalı`, () => {
    before(() => { kanalSec(kanal); });

    for (const nasil of ['ayrili', 'elle', 'karisik'] as const) for (const once of ['kol', 'ana'] as const) test(`K1, K2, K3: malzeme ${nasil}, önce ${once} biter; stok 0`, async () => {
      const k = await kur({ ikinciOp: 30 });
      await hazirla(k, nasil);
      const kol = await kolAyir(k.id, 1, 5);
      await planla(kol, null);
      if (nasil === 'ayrili') assert.deepEqual(await ayrili(k.ikinci, k.id, kol), [8, 10]);
      if (nasil === 'elle') assert.equal(await t.pay(kol, k.ikinci), 10);
      if (nasil === 'karisik') assert.deepEqual([await ayrili(k.ikinci, k.id, kol), await t.pay(kol, k.ikinci)], [[0, 10], 0], 'bölmedeki gibi: stoktan beklenen önce kola');
      if (once === 'ana') await kalanlariSay(k.id, 4);
      await kalanlariSay(kol, 5);
      if (once === 'kol') await kalanlariSay(k.id, 4);
      await ikisiDenk(k);
    });

    for (const nasil of ['ayrili', 'elle'] as const) for (const sira of ['partiler', 'ana', 'karisik'] as const) test(`K4: kol partilere dağıtılmış, malzeme ${nasil}, sıra ${sira}`, async () => {
      const k = await kur({ ikinciOp: 30 });
      await hazirla(k, nasil);
      const kol = await kolAyir(k.id, 1, 5);
      await planla(kol, null);
      const [a, b] = await dagit(kol, [3, 2]) as [number, number];
      const isler: [number, number][] = sira === 'partiler' ? [[a, 3], [b, 2], [k.id, 4]] : sira === 'ana' ? [[k.id, 4], [b, 2], [a, 3]] : [[a, 3], [k.id, 4], [b, 2]];
      for (const [e, n] of isler) await kalanlariSay(e, n);
      await ikisiDenk(k);
    });
  });
});
