import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { bolumunTesti } from './bolum-ortak.test.ts';
import { kapananKolOrtami } from './kapanan-kol-hurdasi-ortak.test.ts';

// Kararı hurda olan parçanın işi kapandıktan sonra da elle verilen malzemeden kullandığı pay hesapta kalır (5209).
for (const bolum of [0, 1]) describe(`kapanan hatalı işin hurdası ve elle verilen malzeme, ${bolum + 1}. bölüm (gerçek PostgreSQL)`, { timeout: 180_000 }, () => {
  const test = bolumunTesti(bolum, 2);
  const { kur, verildi, sayimYaz, basla, bitir, stok, hatali, karar, uyarilar, rota, ac, adim } = kapananKolOrtami(`stok_kapanan_kol_hurdasi_${bolum}`);
  type Akis = 'saglam' | 'hurda';

  test('5209: ilk adımda hurda kararından sonra fazla sağlam geri alınınca stokta fazla malzeme kalmaz', async () => {
    const { ham, a, b } = await ac('5', '3', [2, 2]);
    await basla(a, 10);
    await karar(await hatali(a, 1), 'hurda');
    const once = await stok(ham);
    await sayimYaz(a, 1);
    await sayimYaz(a, -1);
    assert.deepEqual(await stok(ham), once, 'fazla sayım ve geri alması birbirini götürür');
    await bitir(a);
    await adim(b, 10, 1);
    for (const op of [20, 30]) { await adim(a, op); await adim(b, op, 1); }
    assert.deepEqual(await stok(ham), { null: 10 });
  });
  test('5209: hurda kararından önce yazılan hurda sonra geri alınınca stokta fazla malzeme kalmaz', async () => {
    const { ham, a, b } = await ac('3', '7', [2, 2]);
    await basla(a, 10);
    const h = await hatali(a, 1);
    await adim(b, 10, 1);
    await sayimYaz(a, 1, 'hurda');
    await karar(h, 'hurda');
    for (const [n, akis] of [[-1, 'saglam'], [1, 'saglam'], [-1, 'hurda']] as [number, Akis][]) await sayimYaz(a, n, akis);
    await bitir(a);
    for (const op of [20, 30]) { await adim(a, op); await adim(b, op, 1); }
    assert.deepEqual(await stok(ham), { null: 10 });
  });
  test('5209: orta adımda hurda kararından sonra karışık geri almada stokta fazla malzeme kalmaz', async () => {
    const { ham, a, b } = await ac('3', '7', [3, 1]);
    await basla(a, 10);
    for (const op of [10, 20, 30]) await adim(b, op);
    await sayimYaz(a, 2);
    await bitir(a);
    await basla(a, 20);
    await karar(await hatali(a, 1), 'hurda');
    for (const [n, akis] of [[-1, 'saglam'], [1, 'hurda'], [2, 'saglam'], [-1, 'hurda']] as [number, Akis][]) await sayimYaz(a, n, akis);
    await bitir(a);
    await adim(a, 30, 1);
    assert.deepEqual(await stok(ham), { null: 10 });
  });
  test('5209: partiye ayrılmamış işte de hurda kararından sonra stokta fazla malzeme kalmaz', async () => {
    const k = await kur({ adimlar: rota('5'), adet: 4, stok: '30' });
    await verildi(k, '3');
    await basla(k.id, 10);
    await sayimYaz(k.id, 2);
    await karar(await hatali(k.id, 1), 'hurda');
    await sayimYaz(k.id, 1);
    await sayimYaz(k.id, -1);
    await bitir(k.id);
    for (const op of [20, 30]) await adim(k.id, op, 2);
    assert.deepEqual(await stok(k.ham), { null: 10 });
  });
  test('5209: biri hurda biri kabul edilen iki hatalıdan sonra öteki partiye haksız eksi ve uyarı çıkmaz', async () => {
    const { ham, a, b } = await ac('5', '7', [3, 2]);
    await basla(a, 10);
    const [h1, h2] = [await hatali(a, 1), await hatali(a, 1)];
    await karar(h1, 'hurda');
    await karar(h2, 'kabul');
    await sayimYaz(a, 1);
    await sayimYaz(a, -1);
    uyarilar.splice(0);
    await bitir(a);
    await adim(b, 10, 1);
    for (const op of [20, 30]) { await adim(a, op, 1); await adim(b, op, 1); }
    assert.deepEqual(uyarilar.splice(0), []);
    assert.deepEqual(await stok(ham), { null: 10 });
  });
});
