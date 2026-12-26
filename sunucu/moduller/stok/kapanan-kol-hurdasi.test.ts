import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// Kararı hurda olan parçanın işi kapandıktan sonra da elle verilen malzemeden kullandığı pay hesapta kalır (5209).
describe('kapanan hatalı işin hurdası ve elle verilen malzeme (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  const { kanalSec, kur, dagit, verildi, sayimYaz, basla, bitir, stok, hatali, karar, uyarilar } = hataliElleOrtami('stok_kapanan_kol_hurdasi');
  before(() => { kanalSec('terminal'); });
  type Akis = 'saglam' | 'hurda';
  const rota = (ham: string) => [{ op: 10, ham, oncul: [] }, { op: 20, oncul: [10] }, { op: 30, oncul: [20], ikinci: '2' }];
  // Stok işin bütün ihtiyacından 10 kg fazladır; elle verilen de bu stoktan çıktığı için sonda 10 kg kalır.
  const ac = async (ham: string, elle: string, paylar: [number, number], onculsuz = false): Promise<{ ham: number; a: number; b: number }> => {
    const adet = paylar[0] + paylar[1];
    const k = await kur({ adimlar: rota(ham).map(({ oncul, ...x }) => (onculsuz ? x : { ...x, oncul })), adet, stok: String(Number(ham) * adet + 10) });
    await verildi(k, elle);
    const [a, b] = await dagit(k.id, paylar) as [number, number];
    return { ham: k.ham, a, b };
  };
  const adim = async (id: number, op: number, ...ek: number[]): Promise<void> => {
    await basla(id, op);
    for (const n of ek) await sayimYaz(id, n);
    await bitir(id);
  };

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
