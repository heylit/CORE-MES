import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { DalAdimi } from './elle-payi-ortak.test.ts';
import { hurdaAzaltmaOrtami } from './hurda-sonra-azaltma-ortak.test.ts';

// Parça başına 5 kg. Geri alınan fazla sayımın malzemesi eksik dönmez (5163, 5165).
const dalli: DalAdimi[] = [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 30, dal: 'B', oncul: [], ikinci: '2' }, { op: 50, oncul: [10, 30] }];
for (const kanal of ['ret', 'terminal'] as const) describe(`fazla sayımın geri alınması, ${kanal} kanalı (gerçek PostgreSQL)`, { timeout: 180_000 }, () => {
  const { kanalSec, kur, verildi, uyarilar, sayimYaz, basla, bitir, say, stok, hal } = hurdaAzaltmaOrtami(`stok_fazla_sayim_geri_${kanal}`);
  const kanalla = async (is: () => Promise<void>): Promise<void> => { kanalSec(kanal); uyarilar.splice(0); await is(); };

  for (const elle of ['3', '5']) test(`5163: dallı işte ${elle} kg elle verilmişken fazla hurda geri alınınca stok hurdadan önceki gibidir`, () => kanalla(async () => {
    const k = await kur({ adimlar: dalli, adet: 2, stok: '10' });
    await verildi(k, elle);
    await basla(k.id, 10);
    await sayimYaz(k.id, 1);
    const once = await hal(k);
    for (const kez of ['ilk', 'ikinci']) {
      await sayimYaz(k.id, 1, 'hurda');
      await sayimYaz(k.id, -1, 'hurda');
      assert.deepEqual(await hal(k), once, `${kez} düzeltme`);
    }
    uyarilar.splice(0);
    await bitir(k.id);
    await say(k.id, 2, 0, 30);
    await say(k.id, 2, 0, 50);
    assert.deepEqual([uyarilar.splice(0), await stok(k.ham)], [[], {}]);
  }));
  for (const elle of ['5', '7']) test(`5165: ${elle} kg'ı elle verilmiş işte sağlam geri alınıp hurda yazılır; hurdanın ne zaman yazıldığı sonucu değiştirmez`, () => kanalla(async () => {
    const kos = async (dizi: readonly (readonly [number, 'saglam' | 'hurda'])[]): Promise<string[]> => {
      const k = await kur({ adet: 3, stok: '15' });
      await verildi(k, elle);
      await basla(k.id, 10);
      await sayimYaz(k.id, 1);
      for (const [n, tur] of dizi) await sayimYaz(k.id, n, tur);
      await bitir(k.id);
      await say(k.id, 1, 0, 20);
      await say(k.id, 1, 0, 30);
      return hal(k);
    };
    const dogru = await kos([[-1, 'saglam'], [1, 'hurda'], [1, 'hurda']]);
    assert.deepEqual(await kos([[1, 'hurda'], [-1, 'saglam'], [1, 'hurda']]), dogru);
    // İşin malzemesinden fazlası yalnız terminalde eksiyle yazılır; elle girişte durur.
    if (kanal === 'terminal') assert.deepEqual(await kos([[1, 'hurda'], [1, 'hurda'], [-1, 'saglam']]), dogru);
    assert.deepEqual(dogru.filter((x) => x.startsWith('ham')), [], 'olmayan parça kalmaz');
  }));
});
