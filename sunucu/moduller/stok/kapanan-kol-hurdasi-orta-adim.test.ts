import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kapananKolOrtami } from './kapanan-kol-hurdasi-ortak.test.ts';

// Kararı hurda olan parçanın işi kapandıktan sonra da elle verilen malzemeden kullandığı pay hesapta kalır (5209).
describe('kapanan hatalı işin hurdası: rework, öncülsüz rota ve orta adım (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  const { kur, verildi, sayimYaz, basla, bitir, stok, hatali, karar, rota, ac, adim } = kapananKolOrtami('stok_kapanan_kol_orta_adim');

  test('5209: rework sonrası yeniden hatalı ayrılıp hurda olan parça bir ara işten gelir; fazla sayım ve geri alması yine birbirini götürür', async () => {
    const { ham, a } = await ac('5', '3', [3, 2]);
    await basla(a, 10);
    const h = await hatali(a, 2);
    await karar(h, 'rework');
    await basla(h.kol);
    await sayimYaz(h.kol, 1);
    await bitir(h.kol);
    await basla(h.kol);
    await karar(await hatali(h.kol, 1), 'hurda');
    const once = await stok(ham);
    await sayimYaz(a, 1);
    await sayimYaz(a, -1);
    assert.deepEqual(await stok(ham), once);
  });
  test('5209: öncülü yazılmamış rotada hurda kararından sonraki hesap değişmez', async () => {
    const { ham, a, b } = await ac('5', '3', [2, 2], true);
    await basla(a, 10);
    await karar(await hatali(a, 1), 'hurda');
    await sayimYaz(a, 1);
    await sayimYaz(a, -1);
    await bitir(a);
    await adim(b, 10, 1);
    for (const op of [20, 30]) { await adim(a, op); await adim(b, op, 1); }
    assert.deepEqual(await stok(ham), { null: 10 });
  });
  // Son hurdaya OP 10 çıkışı kalmamıştır: hammaddeden düşer.
  for (const [ad, karari] of [['hurda kararından sonra', true], ['hurda kararı olmadan', false]] as const) test(`5209: orta adımda ${ad} fazla yazılan hurda geri alınınca hammaddesi stoğa döner`, async () => {
    const k = await kur({ adimlar: rota('3'), adet: 3, stok: '19' });
    await verildi(k, '3');
    await adim(k.id, 10, 1, 1);
    await basla(k.id, 20);
    if (karari) await karar(await hatali(k.id, 1), 'hurda'); else await sayimYaz(k.id, 1, 'hurda');
    await sayimYaz(k.id, 1, 'hurda');
    const once = await stok(k.ham);
    await sayimYaz(k.id, 1, 'hurda');
    await sayimYaz(k.id, -1, 'hurda');
    assert.deepEqual(await stok(k.ham), once);
    await bitir(k.id);
    await adim(k.id, 30);
    assert.deepEqual(await stok(k.ham), { null: 10 });
  });
  test('5209: partiye ayrılmış işte orta adımın fazla hurdası geri alınınca hammaddesi stoğa döner', async () => {
    const { ham, a, b } = await ac('3', '3', [4, 2]);
    await adim(a, 10, 1, 1, 1);
    await adim(b, 10, 1);
    await basla(a, 20);
    await karar(await hatali(a, 1), 'hurda');
    for (const n of [1, 1, 1, -1]) await sayimYaz(a, n, 'hurda');
    await bitir(a);
    await adim(b, 20, 1);
    await adim(a, 30);
    await adim(b, 30, 1);
    assert.deepEqual(await stok(ham), { null: 10 });
  });
});
