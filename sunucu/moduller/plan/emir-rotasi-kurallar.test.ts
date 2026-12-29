import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { dugumAnahtari, emirRotalariniAyir } from './emir-rotasi-kurallar.ts';

type Durum = Parameters<typeof emirRotalariniAyir>[0];
const adim = (seq: number, operasyonId?: number) => ({ id: `a${String(seq)}`, seq, ...(operasyonId === undefined ? {} : { operasyonId }) });
const rev = (id: string, itemId: string, status: string, steps: unknown[], rotaStandart = true) => ({ id, itemId, status, rotaStandart, data: { steps } });
const emir = (id: string, r: string | null, ek: Record<string, unknown> = {}) => ({ id, itemId: '5', rev: r, status: 'serbest', ...ek });
// Ürün 5: yürürlükteki revizyon 2'de operasyon 12 öne geçti, 11 çıktı, 13 yeni. Veriler uydurmadır.
const durum = (orders: unknown[]): Durum => ({
  items: [{ id: '5', code: 'MM-5', name: 'Ornek' }, { id: '6', code: 'YM-6', name: 'Ornek yarı' }],
  routes: { 5: { steps: [adim(10, 12), adim(20, 13)] }, 6: { steps: [adim(10, 31)] } },
  routeRevs: [rev('1', '5', 'eski', [adim(10, 11), adim(20, 12)]), rev('2', '5', 'yururlukte', [adim(10, 12), adim(20, 13)]),
    rev('3', '5', 'yururlukte', [adim(10, 14)], false), rev('8', '6', 'eski', [adim(10, 30)]), rev('9', '6', 'yururlukte', [adim(10, 31)])],
  emirler: { orders },
}) as unknown as Durum;
const urunleri = (d: Durum) => d.emirler!.orders.map((o) => o.itemId);

describe('emrin rotası (5528)', () => {
  test('yalnız eski ya da standart olmayan revizyonlu açık emir ayrılır; aynı revizyondakiler tek kaydı paylaşır', () => {
    const d = emirRotalariniAyir(durum([emir('a', '1'), emir('b', '1'), emir('c', '2'), emir('e', '3'), emir('f', '1', { status: 'tamam' }), emir('g', '1', { status: 'iptal' }), emir('h', null)]));
    assert.deepEqual(urunleri(d), ['5~1', '5~1', '5', '5~3', '5', '5', '5']);
    assert.deepEqual(d.items!.map((i) => [i.id, i.code, (i as { asil?: string }).asil]), [['5', 'MM-5', undefined], ['6', 'YM-6', undefined], ['5~1', 'MM-5', '5'], ['5~3', 'MM-5', '5']]);
    assert.deepEqual(d.routes!['5~1']!.steps.map((s) => [s.seq, (s as { asilSeq?: number }).asilSeq]), [[10, undefined], [20, 10]]);
    assert.deepEqual(d.routeRevs!.filter((r) => r.itemId === '5~1').map((r) => r.id), ['1~']);
  });
  test('düğüm patlatmada donmuş revizyonuna bağlanır; revizyonu bilinmeyen düğüm olduğu gibi kalır', () => {
    const k = emir('k', '2', { dugumler: [{ dugum: '1', itemId: '6' }, { dugum: '2', itemId: '6' }] });
    const d = emirRotalariniAyir(durum([k]), new Map([[dugumAnahtari('k', '1'), 8]]));
    assert.deepEqual([urunleri(d), d.emirler!.orders[0]!.dugumler!.map((x) => x.itemId)], [['5'], ['6~8', '6']]);
  });
  test('okunamayan revizyon, başka ürünün revizyonu ya da okunmayan dilim: girdi değişmez', () => {
    const d = durum([emir('a', '77'), emir('b', '8')]);
    assert.equal(emirRotalariniAyir(d), d);
    const rotasiz = { ...durum([emir('a', '1')]), routes: null } as Durum;
    assert.equal(emirRotalariniAyir(rotasiz), rotasiz);
  });
});
