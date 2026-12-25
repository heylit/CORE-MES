import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { DalAdimi, Dizi } from './elle-payi-ortak.test.ts';
import { hurdaAzaltmaOrtami } from './hurda-sonra-azaltma-ortak.test.ts';

// Parça başına 5 kg. Geri alınan fazla sayım, hiç yazılmamış gibi olmalıdır: malzeme ne işe ayrılı kalır (5162) ne de eksik döner (5163, 5165).
const dalli: DalAdimi[] = [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 30, dal: 'B', oncul: [], ikinci: '2' }, { op: 50, oncul: [10, 30] }];
for (const kanal of ['ret', 'terminal'] as const) describe(`fazla sayımın geri alınması, ${kanal} kanalı (gerçek PostgreSQL)`, { timeout: 180_000 }, () => {
  const { o, tx, kanalSec, kur, dagit, verildi, uyarilar, sayimYaz, basla, bitir, say, stok, hal } = hurdaAzaltmaOrtami(`stok_fazla_sayim_geri_${kanal}`);
  const hamAyrilan = async (k: Dizi): Promise<[number, number][]> => (await o().sahip.sorgu<{ e: number; m: number }>(
    'SELECT uretim_emri_id AS e, miktar::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 AND statu_id IS NULL ORDER BY 1', [k.ham])).map((x) => [x.e, x.m]);
  const kanalla = async (is: () => Promise<void>): Promise<void> => { kanalSec(kanal); uyarilar.splice(0); await is(); };

  for (const tur of ['saglam', 'hurda'] as const) test(`5162: bir parti ${tur === 'hurda' ? 'fazla hurda' : 'fazla sağlam'} yazıp geri alınca öteki parti payını sayar`, () => kanalla(async () => {
    const k = await kur({ adet: 2, stok: '10' });
    const [a, b] = await dagit(k.id, [1, 1]) as [number, number];
    await basla(a, 10);
    await sayimYaz(a, 1, tur);
    await sayimYaz(a, -1, tur);
    assert.deepEqual(await hamAyrilan(k), []);
    uyarilar.splice(0);
    await basla(b, 10);
    assert.deepEqual([uyarilar.splice(0), await hal(k)], [[], ['ham OP 10: 10']]);
  }));
  test('5162: haklı sayımı geri alınan parçanın malzemesi işe ayrılı kalır, yeniden sayılınca oradan düşer', () => kanalla(async () => {
    const k = await kur({ adet: 3, stok: '15' });
    await basla(k.id, 10);
    await sayimYaz(k.id, 2);
    await sayimYaz(k.id, -2);
    assert.deepEqual(await hamAyrilan(k), [[k.id, 10]]);
    await sayimYaz(k.id, 2);
    assert.deepEqual([await hamAyrilan(k), await hal(k)], [[], ['ham OP 10: 15']]);
  }));
  test('5162: bir kısmı fazla olan düzeltmede yalnız işin isteyeceği ayrılı kalır; önceden ayrılmış olana dokunulmaz', () => kanalla(async () => {
    const k = await kur({ adet: 3, stok: '40' });
    await basla(k.id, 10);
    await sayimYaz(k.id, 4);
    await sayimYaz(k.id, -3);
    assert.deepEqual(await hamAyrilan(k), [[k.id, 5]], '2 sağlam kaldı, 1 parça daha sayılacak');
    // Elle ayrılmış, işin istediğinden çok malzeme.
    const x = await kur({ adet: 2, stok: '40' });
    await tx((db) => db.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 30)', [x.ham, x.id]));
    await basla(x.id, 10);
    const once = await hamAyrilan(x);
    await sayimYaz(x.id, 1);
    await sayimYaz(x.id, 1);
    await sayimYaz(x.id, -1);
    assert.deepEqual([once, await hamAyrilan(x)], [[[x.id, 25]], [[x.id, 15]]], 'azaltmadan önce ayrılı duran 15 yerinde');
  }));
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
