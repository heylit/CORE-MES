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

const SAAT = 3_600_000;
test('başka işin arkasına taşınan iş sayılır; yeri ve saati değişmeyen iş, sıra eşit uzunlukta olsa da sayılmaz', () => {
  const m1 = (saat: number) => [{ kaynak: 'm1', an: saat * SAAT }];
  assert.deepEqual(turler(yerFarki([is('Y', 'm1', 10 * SAAT), is('X', 'm1', 20 * SAAT)], eski({ X: m1(0), Y: m1(10) }))), ['X:sira']);
  // Öndeki iki iş birden arkaya geçince yerinde kalan tek iş değil, geçen ikisi sayılır; yarım saatten az kayan iş de yerindedir.
  assert.deepEqual(turler(yerFarki([is('Y', 'm1', 10.4 * SAAT), is('A', 'm1', 20 * SAAT), is('B', 'm1', 25 * SAAT)], eski({ A: m1(0), B: m1(5), Y: m1(10) }))), ['A:sira', 'B:sira']);
});

test('yüzlerce rastgele taşımada taşınmayan iş hiç sayılmaz, taşınan en çok bir kez sayılır', () => {
  let t = 7;
  const r = (n: number) => { t = (t * 48_271) % 2_147_483_647; return t % n; };
  for (let d = 0; d < 500; d++) {
    const n = 2 + r(8), k = `I${String(r(n))}`;
    const e = eski(Object.fromEntries(Array.from({ length: n }, (_, i) => [`I${String(i)}`, [{ kaynak: 'm1', an: i * 10 * SAAT }]])));
    const y = turler(yerFarki(Array.from({ length: n }, (_, i) => is(`I${String(i)}`, 'm1', (`I${String(i)}` === k ? r(n) * 10 + 5 : i * 10) * SAAT)), e));
    assert.ok(y.length === 0 || (y.length === 1 && y[0] === `${k}:sira`), `${String(d)}: ${k} taşındı, ${y.join(', ')} sayıldı`);
  }
});

test('saat: ötekilerde yarım saat, elle yerleştirilende bir dakika aranır; geçmişteki saat şimdiye çekilir', () => {
  const dk = 60_000;
  assert.deepEqual([saatFarkli(0, 29 * dk, 0, false), saatFarkli(0, 30 * dk, 0, false), saatFarkli(0, 30_000, 0, true), saatFarkli(0, dk, 0, true)], [false, true, false, true]);
  assert.equal(saatFarkli(0, 60 * dk, 60 * dk, false), false);
  assert.equal(saatFarkli(0, 95 * dk, 60 * dk, false), true);
});
