import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fazlaHurdaOrtami, ROTALAR, type Olay } from './rework-fazla-hurda-ortak.test.ts';

const KOL_SAGLAM: Olay[] = [['KS', 3], ['KB'], ['KS', 3]];
const N: Record<number, [string, string]> = { 0: ['25/20', '40/5'], 1: ['20/20', '35/5'], 2: ['15/20', '30/5'], 3: ['10/20', '25/5'], 4: ['5/20', '20/5'] };
const SIRALAR: Record<string, [Olay[], string[]]> = {
  // Kol hurdası ilk üçünü gelen hâlden alır; dördüncüsü kabul edilmiş parçadır.
  'kolda 3 parça, tek sayımla 4 hurda': [[['KH', 4]], ['20/5']],
  'kolda 3 hurda, sonra 1 hurda daha': [[['KH', 3], ['KH', 1]], ['25/5', '20/5']],
  '1 sağlam, 2 hurda, hurdalar tek tek geri alınır': [[['S', 1], ['H', 2], ['H', -1], ['H', -1]], ['25/20', '15/20', '20/20', '25/20']],
  '1 sağlam, 1 hurda, sağlam geri alınır': [[['S', 1], ['H', 1], ['S', -1]], ['25/20', '20/20', '25/15']],
  'sağlam yok, 1 hurda': [[['H', 1]], ['25/15']],
  'kabul edilenden de çok hurda': [[['S', 1], ['H', 6]], ['25/20', '0/15']],
  'tekrar adımında 1 sağlam, 1 hurda, sağlam geri alınır': [[['S', 1], ['B'], ['S', 1], ['H', 1], ['S', -1]], ['25/20', '30/15', '25/15', '25/15']],
  // Fazlanın biri adımda kalır: geri alınan sağlamın yerine yalnız bir hurda gelen hâle döner.
  'tekrar adımında 1 sağlam, 2 hurda, sağlam geri alınır': [[['S', 1], ['B'], ['S', 1], ['H', 2], ['S', -1]], ['25/20', '30/15', '20/15', '20/15']],
  'kolun tekrar adımında 3 sağlam, 2 hurda, sağlamın biri geri alınır': [[['KS', 3], ['KB'], ['KS', 3], ['KH', 2], ['KS', -1]], ['25/20', '40/5', '30/5', '30/5']],
};
for (const kanal of ['ret', 'terminal'] as const) for (const n of [1, 2]) {
  SIRALAR[`önce ${String(n)} hurda, sonra 1 sağlam (${kanal})`] = [[['H', n], ['S', 1], ['B'], ...KOL_SAGLAM, ['S', 1]], [n === 1 ? '25/15' : '20/15', N[n]![0], N[n]![0], N[n]![1], n === 1 ? '40/0' : '35/0']];
  SIRALAR[`tekrar adımında 1 sağlam, ${String(n)} hurda (${kanal})`] = [[['S', 1], ['B'], ['S', 1], ['H', n], ...KOL_SAGLAM], n === 1 ? ['25/20', '30/15', '25/15', '25/15', '40/0'] : ['25/20', '30/15', '20/15', '20/15', '35/0']];
}
for (const kanal of ['ret', 'terminal'] as const) for (const n of [0, 1, 2, 3, 4])
  SIRALAR[`1 sağlam, ${String(n)} hurda (${kanal})`] = [[['S', 1], ...(n === 0 ? [] : [['H', n] as Olay]), ['B'], ...KOL_SAGLAM, ['S', 1]], ['25/20', ...(n === 0 ? [] : [N[n]![0]]), N[n]![0], N[n]![1], `${String(45 - 5 * n)}/0`]];

describe('5334 rework ve tekrar adımında oradaki parçadan çok hurda (gerçek PostgreSQL)', () => {
  const t = fazlaHurdaOrtami('stok_rework_fazla');
  for (const [ad, [olaylar, beklenen]] of Object.entries(SIRALAR)) test(`düz rota: ${ad}`, async () => {
    t.kanalSec(ad.includes('(terminal)') ? 'terminal' : 'ret');
    try {
      const k = await t.kurFazla({ adimlar: ROTALAR.duz });
      assert.deepEqual(await t.kos(k, olaylar), beklenen);
      if (!ad.startsWith('kabul')) t.temiz();
    } finally { t.kanalSec('ret'); t.uyarilar.splice(0); }
  });
});
