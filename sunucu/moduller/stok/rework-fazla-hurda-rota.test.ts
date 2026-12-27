import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fazlaHurdaOrtami, ROTALAR, type Olay } from './rework-fazla-hurda-ortak.test.ts';

const KOL: Olay[] = [['KS', 3], ['KB'], ['KS', 3]];
const IKI: Olay[] = [['S', 1], ['H', 2], ['B'], ...KOL, ['S', 1]];
const ONCE: Olay[] = [['H', 2], ['S', 1], ['B'], ...KOL, ['S', 1]];
const TEKRAR: Olay[] = [['S', 1], ['B'], ['S', 1], ['H', 2], ...KOL];
const GERI: Olay[] = [['S', 1], ['H', 1], ['S', -1]];
type Ortam = ReturnType<typeof fazlaHurdaOrtami>;
type Kurulum = [Parameters<Ortam['kurFazla']>[0], Parameters<Ortam['kurFazla']>[1]?];
const ILK: [string, Olay[], string][] = [
  ['1 sağlam, 2 hurda', IKI, '25/20 15/20 15/20 30/5 35/0'],
  ['önce 2 hurda, sonra 1 sağlam', ONCE, '20/15 15/20 15/20 30/5 35/0'],
  ['tekrar adımında 1 sağlam, 2 hurda', TEKRAR, '25/20 30/15 20/15 20/15 35/0'],
  ['1 sağlam, 1 hurda, sağlam geri alınır', GERI, '25/20 20/20 25/15'],
  ['tekrar adımında 1 sağlam, 2 hurda, sağlam geri alınır', [['S', 1], ['B'], ['S', 1], ['H', 2], ['S', -1]], '25/20 30/15 20/15 20/15'],
  ['kolda tek sayımla 4 hurda', [['KH', 4]], '20/5'],
  ['kolun tekrar adımında 4 hurda', [['KS', 3], ['KB'], ['KH', 4]], '25/20 20/5'],
];
// Hatalı adıma gelen parça da yarı mamuldür: toplam aynı kalır, hurda hangi hâlden düştüğüyle ayrılır.
const IKINCI: [string, Olay[], string, number[]][] = [
  ['1 sağlam, 2 hurda', IKI.slice(0, 2), '45/0 35/0', [20, 15]],
  ['tekrar adımında 1 sağlam, 2 hurda', TEKRAR, '45/0 45/0 35/0 35/0 35/0', [35]],
  ['kolda tek sayımla 4 hurda', [['KH', 4]], '25/0', [5, 20]],
];
const ELLE: [string, Olay[], string][] = [
  ['tekrar adımında 1 sağlam, 2 hurda', TEKRAR, '20/15 20/15 10/15 10/15 25/0'],
  ['1 sağlam, 1 hurda, sağlam geri alınır', GERI, '20/15 20/15 20/15'],
  ['kolda tek sayımla 4 hurda', [['KH', 4]], '15/0'],
];

describe('5334 rework adımında fazla hurda, rotalar (gerçek PostgreSQL)', () => {
  const t = fazlaHurdaOrtami('stok_rework_rota');
  const dene = async ([o, ek]: Kurulum, olaylar: Olay[], beklenen: string, haller?: number[]): Promise<void> => {
    const k = await t.kurFazla(o, ek);
    assert.equal((await t.kos(k, olaylar)).join(' '), beklenen);
    if (haller !== undefined) assert.deepEqual(Object.values(await t.stok(k.ham)).filter((m) => m !== 0), haller);
    t.temiz();
  };
  for (const rota of ['onculu', 'dalli'] as const) for (const [ad, olaylar, beklenen] of ILK)
    test(`${rota}: ${ad}`, () => dene([{ adimlar: ROTALAR[rota] }], olaylar, beklenen));
  for (const rota of ['duz', 'onculu'] as const) for (const [ad, olaylar, beklenen, haller] of IKINCI)
    test(`${rota}, hatalı adım ikinci adım: ${ad}`, () => dene([{ adimlar: ROTALAR[rota] }, { ilkAdimSaglam: true }], olaylar, beklenen, haller));
  for (const [ad, olaylar, beklenen] of ELLE)
    test(`düz, 10 kg elle verilmiş: ${ad}`, () => dene([{ adimlar: ROTALAR.duz }, { elle: '10' }], olaylar, beklenen));
  test('dalli: hurdası sayılan sağlam geri alınınca hammadde o işe ayrılı kalmaz, kol sayımını bitirir', async () => {
    const k = await t.kurFazla({ adimlar: ROTALAR.dalli });
    assert.equal((await t.kos(k, [['S', 1], ['B'], ['KS', 3], ['KB'], ['S', 1], ['H', 2], ['S', -1], ['KS', 3]])).join(' '), '25/20 25/20 30/15 20/15 20/15 35/0');
    t.temiz();
  });
  test('düz, 1,6666 kg: gram kaymaz, iş biter', () =>
    dene([{ adimlar: [{ op: 100, ham: '1.6666' }, { op: 200 }, { op: 300 }], birAdet: '1.6666', stok: '15' }], IKI, '8.333/6.667 4.999/6.667 4.999/6.667 9.999/1.667 11.666/0'));
});
