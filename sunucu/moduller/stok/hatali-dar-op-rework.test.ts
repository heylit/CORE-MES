import { before, describe, test } from 'node:test';
import { emirBaslat } from '../uretim-emirleri/disari.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5085: ayrılan parçanın hepsi rework adımında yeniden hatalı çıkar; ayrılır, iş biter, malzeme bir kez düşer. 9 parça, 5 kg/parça. Veriler
// uydurmadır.
describe('5085 rework adımında yeniden hatalı çıkan parça (gerçek PostgreSQL)', () => {
  const { bitir, dagit, denkMi, hataliylaBitir, hataliylaKolsuz, kalaniSay, kanalSec, karar, kim, kur, makineVer, say, sayimYaz, tx, verildi } = hataliElleOrtami('stok_hatali_dar_op_rework');
  before(() => { kanalSec('ret'); });
  for (const elle of [null, '23'] as const) for (const adet of [1, 3]) {
    test(`KN-33 OP 20'de partiden ayrılan ${String(adet)} parçanın hepsi rework adımında yeniden hatalı, ${elle === null ? 'elle malzeme yok' : `${elle} kg elle`}`, async () => {
      const k = await kur({ adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }] });
      if (elle !== null) await verildi(k, elle);
      await say(k.id, 9);
      const [a, b] = await dagit(k.id, [4, 5]) as [number, number];
      const h = (await hataliylaBitir(b, 5 - adet, adet))[0]!;
      await karar(h, 'rework');
      await karar(await hataliylaKolsuz(h.kol, adet), 'rework');
      await kalaniSay(h.kol, adet);
      await kalaniSay(a, 4);
      await kalaniSay(b, 5);
      await denkMi(k);
    });
  }

  // Rework adımının tekrarı da reworktür: parçanın hâli değişmez, elle verilenin hesabına girmez.
  for (const elle of [null, '10', '23', '45'] as const) for (const son of ['rework', 'kabul', 'tekrarda 1 hurda'] as const) {
    test(`KN-34 OP 20'de ayrılan 3 parçanın hepsi rework adımında yeniden hatalı, ${son}, ${elle === null ? 'elle malzeme yok' : `${elle} kg elle`}`, async () => {
      const k = await kur({ adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }] });
      if (elle !== null) await verildi(k, elle);
      await say(k.id, 9);
      const h = (await hataliylaBitir(k.id, 6, 3))[0]!;
      await karar(h, 'rework');
      await karar(await hataliylaKolsuz(h.kol, 3), son === 'tekrarda 1 hurda' ? 'rework' : son);
      if (son === 'tekrarda 1 hurda') {
        await say(h.kol, 3);
        await say(h.kol, 2, 1);
      }
      const kalan = son === 'tekrarda 1 hurda' ? 2 : 3;
      await kalaniSay(h.kol, kalan);
      await kalaniSay(k.id, 6 + kalan);
      await denkMi(k);
    });
  }

  // Ayrılan 2 parça rework'ten sonra tekrar adımında hurda olur: hurdası bir kez düşer, kalan 7 parça malzemesiz kalmaz.
  for (const elle of [null, '45'] as const) for (const dagitilmis of [false, true]) {
    test(`KN-35 ${dagitilmis ? 'rework adımından dağıtılmış partide' : 'bölünmemiş işte'} tekrar adımından ayrılan 2 parça ikinci tekrarda hurda, ${elle === null ? 'elle malzeme yok' : `${elle} kg elle`}`, async () => {
      const k = await kur({ adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }] });
      if (elle !== null) await verildi(k, elle);
      await karar(await hataliylaKolsuz(k.id, 9), 'rework');
      const [a, b] = dagitilmis ? await dagit(k.id, [4, 5]) as [number, number] : [null, k.id];
      const n = dagitilmis ? 5 : 9;
      await say(b, n);
      const h = (await hataliylaBitir(b, n - 2, 2))[0]!;
      await karar(h, 'rework');
      await say(h.kol, 2);
      await makineVer(h.kol);
      await tx((db) => emirBaslat(db, kim('operator'), h.kol));
      await sayimYaz(h.kol, 2, 'hurda');
      await bitir(h.kol);
      await kalaniSay(b, n - 2);
      if (a !== null) await kalaniSay(a, 4);
      await denkMi(k);
    });
  }
});
