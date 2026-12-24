import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import type { DalAdimi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami, type Ayrilan } from './hatali-parca-elle-ortak.test.ts';

// 5066: dallı işin (ya da partisinin) bütün parçaları hatalı ayrılır, kol açılmadan karar verilir. 9 adet; A dalı 5 kg hammadde, B dalı 2 kg
// ikinci malzeme, son adım iki dalı birleştirir. Ölçü: iş biter, iki malzeme de sıfıra iner, eksi satır ve ayrılan kalmaz.
const IKI_ADIMLI: DalAdimi[] = [
  { op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 20, dal: 'A', oncul: [10] }, { op: 40, dal: 'B', oncul: [], ikinci: '2' }, { op: 60, oncul: [20, 40] },
];
describe('5066 dallı işte kol açılmadan karar verilen hatalı parça (gerçek PostgreSQL)', () => {
  const { kanalSec, kur, verildi, denkMi, karar, kalaniSay, hataliylaBitir, hataliylaKolsuz, dagit, say, stok } = hataliElleOrtami('stok_dalli_kolsuz_hatali');
  type Is = Awaited<ReturnType<typeof kur>>;
  before(() => { kanalSec('ret'); });
  const bitti = async (x: Is): Promise<void> => { await denkMi(x); await denkMi(x, 0, x.ikinci); };

  for (const k of ['kabul', 'sartli_kabul', 'rework'] as const) {
    test(`dal başında bütün iş, ${k}`, async () => {
      const x = await kur({ dalli: true, ikinciOp: 20 });
      await karar(await hataliylaKolsuz(x.id), k);
      await kalaniSay(x.id, 9);
      await bitti(x);
    });
    test(`dal başında bir partinin tamamı, ${k}`, async () => {
      const x = await kur({ dalli: true, ikinciOp: 20 });
      const [a, b] = await dagit(x.id, [5, 4]) as [number, number];
      await karar(await hataliylaKolsuz(a, 5), k);
      await kalaniSay(a, 5); await kalaniSay(b, 4);
      await bitti(x);
    });
    test(`dalın ikinci adımında, ${k}`, async () => {
      const x = await kur({ adimlar: IKI_ADIMLI });
      await say(x.id, 9);
      await karar(await hataliylaKolsuz(x.id), k);
      await kalaniSay(x.id, 9);
      await bitti(x);
    });
    test(`iki dalda da, ${k}`, async () => {
      const x = await kur({ adimlar: IKI_ADIMLI });
      await karar(await hataliylaKolsuz(x.id), k);
      if (k === 'rework') { await say(x.id, 9); await say(x.id, 9); }
      await say(x.id, 9);
      await karar(await hataliylaKolsuz(x.id), k);
      await kalaniSay(x.id, 9);
      await bitti(x);
    });
    test(`rework görmüş parçanın tekrarında bütün iş yine hatalı, ${k}`, async () => {
      const x = await kur({ adimlar: IKI_ADIMLI });
      await say(x.id, 9);
      await karar(await hataliylaKolsuz(x.id), 'rework');
      await say(x.id, 9);
      const h: Ayrilan = await hataliylaKolsuz(x.id);
      await karar(h, k);
      await kalaniSay(x.id, 9);
      await bitti(x);
    });
    for (const elle of ['45', '10']) test(`hammaddenin ${elle} kg'ı elle verilmiş, ${k}`, async () => {
      const x = await kur({ dalli: true, ikinciOp: 20 });
      await verildi(x, elle);
      await karar(await hataliylaKolsuz(x.id), k);
      await kalaniSay(x.id, 9);
      await bitti(x);
    });
    test(`dalın ikinci adımında, hammaddenin 10 kg'ı elle verilmiş, ${k}`, async () => {
      const x = await kur({ adimlar: IKI_ADIMLI });
      await verildi(x, '10');
      await say(x.id, 9);
      await karar(await hataliylaKolsuz(x.id), k);
      await kalaniSay(x.id, 9);
      await bitti(x);
    });
    for (const elle of ['45', '10']) test(`kol açılan dallı işte hammaddenin ${elle} kg'ı elle verilmiş, ${k}`, async () => {
      const x = await kur({ dalli: true, ikinciOp: 20 });
      await verildi(x, elle);
      const [h] = await hataliylaBitir(x.id, 7, 2) as [Ayrilan];
      await karar(h, k);
      await kalaniSay(h.kol, 2); await kalaniSay(x.id, 9);
      await bitti(x);
    });
  }
  test('rework sonrası tekrarda 7 sağlam, 2 hurda: hurdanın malzemesi önceki adımdan düşer, artık kalmaz', async () => {
    const x = await kur({ adimlar: IKI_ADIMLI });
    await say(x.id, 9);
    await karar(await hataliylaKolsuz(x.id), 'rework');
    await say(x.id, 9);
    await say(x.id, 7, 2);
    assert.deepEqual(Object.values(await stok(x.ham)), [35]);
    await say(x.id, 7); await say(x.id, 7);
    await denkMi(x); await denkMi(x, 4, x.ikinci);
  });
});
