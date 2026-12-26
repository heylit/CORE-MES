import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5224: çarpanlı dalda hurda hammaddenin yuvarlama artığından (1 gram) düşmüştür. Hurda bütünüyle geri alınınca artık da döner; dönmezse
// birleşme adımı o gramı eksiye yazar ve haksız uyarır.
describe('çarpanlı dalda geri alınan hurdanın yuvarlama artığı (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = hataliElleOrtami('stok_carpanli_hurda_gerisi');
  before(() => t.kanalSec('terminal'));
  type Sayim = readonly [adet: number, tur: 'saglam' | 'hurda'];
  // İki mamul, her birine daldan üç parça; 6 kg'ın 5'i elle verilir, ilk parça sayılmış olarak başlanır.
  const dene = async (sayimlar: readonly Sayim[]): Promise<void> => {
    const k = await t.kur({ adimlar: [{ op: 5, dal: 'B', oncul: [], ikinci: '2' }, { op: 10, dal: 'A', oncul: [], ham: '3' }, { op: 12, dal: 'A', oncul: [10], carpan: 3 }, { op: 30, oncul: [5, 12] }], adet: 2, stok: '16' });
    await t.verildi(k, '5');
    await t.say(k.id, 2, 0, 5);
    await t.say(k.id, 2, 0, 10);
    await t.basla(k.id, 12);
    for (const [adet, tur] of sayimlar) await t.sayimYaz(k.id, adet, tur);
    await t.bitir(k.id);
    t.uyarilar.splice(0);
    await t.say(k.id, 2, 0, 30);
    assert.deepEqual(t.uyarilar.splice(0), []);
    const kalan = Object.entries(await t.stok(k.ham) as Record<string, number>).filter(([, m]) => Math.round(m * 1000) !== 0);
    assert.deepEqual(kalan, [['null', 10]]);
  };
  test('hurda, sağlamlar, hurda geri, eksik sağlam', () => dene([[1, 'hurda'], [4, 'saglam'], [-1, 'hurda'], [1, 'saglam']]));
  test('iki hurda ayrı ayrı girilip geri alınır', () => dene([[1, 'hurda'], [4, 'saglam'], [1, 'hurda'], [-1, 'hurda'], [-1, 'hurda'], [1, 'saglam']]));
  test('iki hurda birer birer geri alınır, arada sağlam sayılır', () => dene([[2, 'hurda'], [3, 'saglam'], [-1, 'hurda'], [1, 'saglam'], [-1, 'hurda'], [1, 'saglam']]));
  test('geri alınan sağlam yeniden sayılır', () => dene([[1, 'hurda'], [4, 'saglam'], [-1, 'hurda'], [1, 'saglam'], [-1, 'saglam'], [1, 'saglam']]));
  test('hurdasız sayım', () => dene([[5, 'saglam']]));
});
