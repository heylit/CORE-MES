import assert from 'node:assert/strict';
import { test } from 'node:test';
import { saatFarkli, yerFarki, type FarkYeri } from './plan-farki.ts';

// 4949: iki planın iş iş farkının tek kuralı. Veriler uydurmadır.
const is = (kimlik: string, kaynak: string, an: number, anahtar = kimlik) => ({ kimlik, anahtar, kaynak, an });
const eski = (l: Record<string, FarkYeri[]>) => new Map(Object.entries(l));
const turler = (l: { is: { kimlik: string }; tur: string }[]) => l.map((x) => `${x.is.kimlik}:${x.tur}`).sort();

test('yeni, tezgâhı değişen ve sırası değişen ayrılır; öne alınan tek iş sayılır, arkasına itilenler sayılmaz', () => {
  const e = eski({ A: [{ kaynak: 'm1', an: 1 }], B: [{ kaynak: 'm1', an: 2 }], C: [{ kaynak: 'm1', an: 3 }], D: [{ kaynak: 'm2', an: 1 }] });
  assert.deepEqual(turler(yerFarki([is('C', 'm1', 1), is('A', 'm1', 5), is('B', 'm1', 6), is('D', 'm1', 9), is('E', 'm2', 1)], e)), ['C:sira', 'D:tezgah', 'E:yeni']);
});

test('yalnız saatler kaydıysa yer farkı yoktur; aynı anda başlayan işlerin eski dizilişi fark sayılmaz', () => {
  const e = eski({ A: [{ kaynak: 'k1', an: 1 }], B: [{ kaynak: 'k1', an: 2 }] });
  assert.deepEqual(yerFarki([is('A', 'k1', 40), is('B', 'k1', 50)], e), []);
  assert.deepEqual(yerFarki([is('B', 'k1', 40), is('A', 'k1', 40)], e), []);
});

test('bölünmüş iş: parçalardan biri o tezgâhtaysa tezgâhı değişmiş sayılmaz', () => {
  const e = eski({ A: [{ kaynak: 'm1', an: 1 }, { kaynak: 'm2', an: 1 }] });
  assert.deepEqual(turler(yerFarki([is('A~0', 'm1', 1, 'A'), is('A~1', 'm3', 1, 'A')], e)), ['A~1:tezgah']);
});

test('saat: ötekilerde yarım saat, elle yerleştirilende bir dakika aranır; geçmişteki saat şimdiye çekilir', () => {
  const dk = 60_000;
  assert.deepEqual([saatFarkli(0, 29 * dk, 0, false), saatFarkli(0, 30 * dk, 0, false), saatFarkli(0, 30_000, 0, true), saatFarkli(0, dk, 0, true)], [false, true, false, true]);
  assert.equal(saatFarkli(0, 60 * dk, 60 * dk, false), false);
  assert.equal(saatFarkli(0, 95 * dk, 60 * dk, false), true);
});
